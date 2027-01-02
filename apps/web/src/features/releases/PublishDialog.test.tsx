import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { renderAt, stubApi } from "../../test/renderAt.tsx";
import { PublishDialog } from "./components/PublishDialog.tsx";

afterEach(() => vi.unstubAllGlobals());

const snapshot = (css = "") => ({ name: "Acme", description: "", tokens: {}, components: [], styles: css, docs: [], assets: [] });
const open = (released?: ReturnType<typeof snapshot>, draft = snapshot()) => {
  const sent = stubApi({
    "GET /design-systems/d1/releases": released ? [{ number: 1 }] : [],
    "GET /design-systems/d1/releases/1": { snapshot: released },
    "GET /design-systems/d1/draft/snapshot": draft,
  });
  renderAt(<PublishDialog id="d1" open onOpenChange={() => {}} />, "/", "/");
  return sent;
};
const publish = () => screen.getByRole<HTMLButtonElement>("button", { name: "Publish" });

it("needs release notes for the first release", async () => {
  const sent = open();
  await screen.findByText(/This is the first release/);
  fireEvent.click(publish());
  await screen.findByText("Release notes are required");
  expect(sent.filter((s) => s.call.startsWith("POST"))).toEqual([]);
});

it("can't publish when nothing changed since the last release", async () => {
  open(snapshot());
  await screen.findByText(/No changes since v1/);
  expect(publish().disabled).toBe(true);
});

it("starts the notes with what changed", async () => {
  open(snapshot(), snapshot(".btn {}"));
  const notes = await screen.findByLabelText<HTMLTextAreaElement>("Release notes");
  await waitFor(() => expect(notes.value).toBe("- Shared styles: changed Shared CSS"));
});
