import { api } from "@composa/api-client";
import { afterEach, expect, it, vi } from "vitest";
import { handleMutationError } from "./errors.ts";

const toast = vi.hoisted(() => vi.fn());
vi.mock("./toast.tsx", () => ({ toast }));

afterEach(() => { vi.unstubAllGlobals(); toast.mockReset(); });

// What the server sends once the session cookie has expired or been revoked: a 401 with no body.
const save = () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 401 })));
  return api.draft.saveStyles("abc", { css: "", version: 1 }).then(() => { throw new Error("saved"); }, (e: Error) => e);
};

it("says the user is signed out instead of 'HTTP 401', wherever the message is shown", async () => {
  expect((await save()).message).toBe("You've been signed out. Sign in again in a new tab, then retry.");
});

it("offers to sign in in a new tab, so unsaved text stays", async () => {
  const open = vi.fn();
  vi.stubGlobal("open", open);
  handleMutationError(await save());
  expect(toast).toHaveBeenCalledWith("You've been signed out. Sign in again in a new tab, then retry.", expect.objectContaining({ label: "Sign in" }));
  toast.mock.calls[0][1].onClick();
  expect(open).toHaveBeenCalledWith("/login", "_blank", "noopener");
});
