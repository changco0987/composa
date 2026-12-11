import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { TokensPage } from "./routes/TokensPage.tsx";

const doc = { name: "T", version: 1, color: { tokens: [{ name: "color-primary", value: "#7b1113", usage: "u" }] } };

afterEach(() => vi.unstubAllGlobals());

it("edits a colour and PUTs the whole document with the version", async () => {
  const calls: { method: string; url: string; body?: string }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    calls.push({ method: init.method ?? "GET", url, body: init.body as string | undefined });
    const body = init.method === "PUT" ? JSON.parse(init.body as string) : { document: doc, version: 3 };
    return new Response(JSON.stringify({ ...body, version: init.method === "PUT" ? 4 : 3 }), { status: 200, headers: { "Content-Type": "application/json" } });
  }));
  const router = createMemoryRouter([{ path: "/ds/:id/tokens", element: <TokensPage /> }], { initialEntries: ["/ds/abc/tokens"] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);

  const input = await screen.findByLabelText("Value of color-primary");
  const user = userEvent.setup();
  const save = screen.getByRole("button", { name: "Save" });
  expect(save).toBeDisabled();
  await user.clear(input);
  await user.type(input, "#123456");
  expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
  await user.click(save);

  await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
  const put = calls.find((c) => c.method === "PUT")!;
  expect(put.url).toBe("/api/design-systems/abc/draft/tokens");
  const sent = JSON.parse(put.body!);
  expect(sent.version).toBe(3);
  expect(sent.document.color.tokens[0].value).toBe("#123456");
  expect(sent.document.name).toBe("T");
});
