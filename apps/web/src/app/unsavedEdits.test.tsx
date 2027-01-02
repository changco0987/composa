import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ComponentPage, StylesPage } from "../features/components/index.ts";
import { DocPage } from "../features/docs/index.ts";
import { TokensPage } from "../features/tokens/index.ts";
import { DsGate } from "./DsLayouts.tsx";
import { SearchButton } from "./SearchPalette.tsx";

// Monaco doesn't run in jsdom.
vi.mock("../shared/CodeEditor.tsx", () => ({
  CodeEditor: ({ label, value, onChange }: { label: string; value: string; onChange?: (v: string) => void }) => <textarea aria-label={label} value={value} onChange={(e) => onChange?.(e.target.value)} />,
}));

// The toast's timer and fade-out outlive a test; only its message and action matter here.
const toasts = vi.hoisted((): { title: string; action?: { onClick: () => void } }[] => []);
vi.mock("../shared/toast.tsx", () => ({ toast: (title: string, action?: { onClick: () => void }) => toasts.push({ title, action }) }));

/** A server holding one version of each draft resource; `text` is the field each test edits. */
let server: { version: number; text: string; down: boolean; gone: boolean; puts: { version: number }[]; summaryReads: number };
const resources: Record<string, () => unknown> = {
  "": () => ({ id: "abc", name: "DS", myRole: "owner", archivedAt: null, latestRelease: null, version: 1 }),
  "/draft/tokens": () => ({ document: { name: "T", version: 1, color: { tokens: [{ name: "color-primary", value: server.text, usage: "" }] } }, version: server.version }),
  "/draft/styles": () => ({ css: server.text, version: server.version }),
  "/draft/components": () => [{ id: "c1", name: "Button", group: "Forms", subtitle: server.text, height: 100, readme: "", previewHtml: "", version: server.version }],
  "/draft/docs": () => [{ id: "d1", slug: "intro", title: server.text, markdown: "", order: 0, version: server.version }],
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

beforeEach(() => {
  server = { version: 3, text: "#111111", down: false, gone: false, puts: [], summaryReads: 0 };
  toasts.length = 0;
  // Missing in jsdom.
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    if (server.gone) return json({ title: "Not Found", status: 404 }, 404);
    if (server.down) return json({ title: "Server error" }, 500);
    if (init.method === "PUT") {
      await new Promise((r) => setTimeout(r, 20));
      const body = JSON.parse(init.body as string) as { version: number };
      server.puts.push(body);
      if (body.version !== server.version) return json({ title: "Edit conflict", status: 409 }, 409);
      return json({ ...body, version: ++server.version });
    }
    await new Promise((r) => setTimeout(r, 20));
    if (url === "/api/design-systems/abc") server.summaryReads++;
    return json(resources[url.replace("/api/design-systems/abc", "")]?.() ?? []);
  }));
});
afterEach(() => vi.unstubAllGlobals());

function open(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: "/ds/:id", element: <><SearchButton /><DsGate /></>, children: [
    { path: "tokens", element: <TokensPage /> },
    { path: "components/styles", element: <StylesPage /> },
    { path: "components/:componentId", element: <ComponentPage /> },
    { path: "docs/:pageId", element: <DocPage /> },
  ] }], { initialEntries: [`/ds/abc/${path}`] });
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  return client;
}
const teammateSaves = () => { server.version = 4; server.text = "#222222"; };

const editors = [
  { path: "tokens", label: "Value of color-primary" },
  { path: "components/styles", label: "Shared styles CSS" },
  { path: "components/c1", label: "Subtitle" },
  { path: "docs/d1", label: "Title" },
];
async function startEditing({ path, label }: (typeof editors)[number]) {
  const client = open(path);
  if (/c1|d1/.test(path)) fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
  return { client, field: await screen.findByLabelText(label) };
}

it.each(editors)("$path: a teammate's save keeps unsaved edits, and saving them is refused instead of overwriting", async (e) => {
  const { client, field } = await startEditing(e);
  fireEvent.change(field, { target: { value: "#abcdef" } });
  teammateSaves();
  await client.refetchQueries();
  await new Promise((r) => setTimeout(r)); // let the refetched data render
  expect(screen.getByLabelText(e.label)).toHaveValue("#abcdef");

  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(toasts.map((t) => t.title)).toEqual(["Someone else saved this first. Reload to see their changes."]));
  expect(server.puts.map((p) => p.version)).toEqual([3]);
  expect(screen.getByLabelText(e.label)).toHaveValue("#abcdef");

  act(() => toasts[0].action!.onClick());
  await waitFor(() => expect(screen.getByLabelText(e.label)).toHaveValue("#222222"));
});

it.each(editors)("$path: without unsaved edits, a teammate's save shows up", async (e) => {
  const { client } = await startEditing(e);
  teammateSaves();
  await client.refetchQueries();
  await waitFor(() => expect(screen.getByLabelText(e.label)).toHaveValue("#222222"));
});

it.each(editors)("$path: opening search while the server is failing keeps unsaved edits", async (e) => {
  const { client, field } = await startEditing(e);
  fireEvent.change(field, { target: { value: "#abcdef" } });
  server.down = true;
  fireEvent.click(screen.getByRole("button", { name: "Search or run a command" }));
  await waitFor(() => expect(client.getQueryState(["ds", "abc"])?.status).toBe("error"));
  await client.refetchQueries();
  await new Promise((r) => setTimeout(r));
  expect(screen.getByLabelText(e.label)).toHaveValue("#abcdef");
});

it.each(editors.slice(2))("$path: a teammate deleting it keeps the unsaved edits", async (e) => {
  const { client, field } = await startEditing(e);
  fireEvent.change(field, { target: { value: "#abcdef" } });
  client.setQueryData(["ds", "abc", "draft", e.path.split("/")[0]], []);
  await new Promise((r) => setTimeout(r));
  expect(screen.getByLabelText(e.label)).toHaveValue("#abcdef");
});

it.each(editors.slice(2))("$path: editing again right after a save starts from the saved version", async (e) => {
  const { client, field } = await startEditing(e);
  fireEvent.change(field, { target: { value: "#abcdef" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
  fireEvent.change(screen.getByLabelText(e.label), { target: { value: "#fedcba" } });
  await client.refetchQueries();
  await new Promise((r) => setTimeout(r));
  expect(screen.getByLabelText(e.label)).toHaveValue("#fedcba");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await screen.findByRole("button", { name: "Edit" });
  expect(server.puts.map((p) => p.version)).toEqual([3, 4]);
});

it.each(editors.slice(0, 2))("$path: text typed while a save is in progress stays, and saves on top of it", async (e) => {
  const { field } = await startEditing(e);
  fireEvent.change(field, { target: { value: "#abcdef" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  fireEvent.change(screen.getByLabelText(e.label), { target: { value: "#fedcba" } });
  await waitFor(() => expect(server.puts).toHaveLength(1));
  await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeEnabled());
  expect(screen.getByLabelText(e.label)).toHaveValue("#fedcba");
  expect(screen.getByText("Unsaved changes")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.queryByText("Unsaved changes")).not.toBeInTheDocument());
  expect(server.puts.map((p) => p.version)).toEqual([3, 4]);
  expect(screen.getByLabelText(e.label)).toHaveValue("#fedcba");
  expect(toasts).toEqual([]);
});

it.each(editors.slice(0, 2))("$path: after a save with nothing typed since, the editor shows the saved copy", async (e) => {
  const { field } = await startEditing(e);
  fireEvent.change(field, { target: { value: "#abcdef" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.queryByText("Unsaved changes")).not.toBeInTheDocument());
  expect(screen.getByLabelText(e.label)).toHaveValue("#abcdef");
  expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
});

const noAccess = "You don't have access to this design system.";

it.each(editors)("$path: losing access closes the open design system on the next background load", async (e) => {
  const { client, field } = await startEditing(e);
  fireEvent.change(field, { target: { value: "#abcdef" } });
  server.gone = true;
  await client.refetchQueries({ queryKey: ["ds", "abc", "draft"] });
  expect(await screen.findByText(noAccess)).toBeInTheDocument();
  expect(screen.queryByLabelText(e.label)).not.toBeInTheDocument();
});

it("tokens: losing access closes the design system when saving", async () => {
  const { field } = await startEditing(editors[0]);
  fireEvent.change(field, { target: { value: "#abcdef" } });
  server.gone = true;
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByText(noAccess)).toBeInTheDocument();
});

it("tokens: a server error in the background doesn't re-check access or close the editor", async () => {
  const { client, field } = await startEditing(editors[0]);
  fireEvent.change(field, { target: { value: "#abcdef" } });
  const reads = server.summaryReads;
  server.down = true;
  await client.refetchQueries({ queryKey: ["ds", "abc", "draft"] });
  await new Promise((r) => setTimeout(r, 50));
  expect(server.summaryReads).toBe(reads);
  expect(screen.getByLabelText(editors[0].label)).toHaveValue("#abcdef");
});
