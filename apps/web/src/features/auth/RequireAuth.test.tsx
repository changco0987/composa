import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { RequireAuth } from "./components/RequireAuth.tsx";

const answer = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const signedIn = answer(200, { id: "u1", displayName: "User A" });

function open(fetch: () => Promise<Response>) {
  vi.stubGlobal("fetch", vi.fn(fetch));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([
    { path: "/login", element: <p>Sign-in page</p> },
    { element: <RequireAuth />, children: [{ path: "/ds/abc/tokens", element: <p>Tokens page</p> }] },
  ], { initialEntries: ["/ds/abc/tokens"] });
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  return { client, router };
}
afterEach(() => vi.unstubAllGlobals());

it("sends people who are signed out to the sign-in page", async () => {
  open(answer(401, { title: "Unauthorized" }));
  expect(await screen.findByText("Sign-in page")).toBeInTheDocument();
});

it.each([
  ["the server fails", answer(502, {})],
  ["the server can't be reached", async () => { throw new TypeError("Failed to fetch"); }],
])("when %s, stays on the page and opens it once Try again works", async (_, fail) => {
  const { router } = open(fail);
  expect(await screen.findByRole("alert")).toHaveTextContent("Can't reach Composa");
  expect(router.state.location.pathname).toBe("/ds/abc/tokens");

  vi.stubGlobal("fetch", vi.fn(signedIn));
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Tokens page")).toBeInTheDocument();
});

it("keeps the message up while retrying", async () => {
  open(answer(502, {}));
  await screen.findByRole("alert");
  let fail!: () => void;
  vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((_, reject) => { fail = () => reject(new TypeError("Failed to fetch")); })));
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("button", { name: "Trying again…" })).toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent("Can't reach Composa");
  fail();
  expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
});

it("keeps the open page when a later check fails, and leaves it once the session has ended", async () => {
  const { client } = open(signedIn);
  await screen.findByText("Tokens page");
  vi.stubGlobal("fetch", vi.fn(answer(502, {})));
  await client.refetchQueries();
  expect(client.getQueryState(["me"])?.status).toBe("error");
  expect(screen.getByText("Tokens page")).toBeInTheDocument();

  vi.stubGlobal("fetch", vi.fn(answer(401, {})));
  await client.refetchQueries();
  expect(await screen.findByText("Sign-in page")).toBeInTheDocument();
});
