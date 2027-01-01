import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { routes } from "./router.tsx";

vi.mock("../features/account/index.ts", () => ({
  AccountSettingsPage: () => <p>Settings page</p>,
  ApiKeysPage: () => { throw new TypeError("Failed to fetch dynamically imported module"); },
}));

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("a page that crashes keeps the app's header, offers a reload, and other pages still open", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(JSON.stringify(url === "/api/auth/me" ? { id: "u1", displayName: "User A" } : []), { headers: { "Content-Type": "application/json" } })));
  const router = createMemoryRouter(routes, { initialEntries: ["/account/api-keys"] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);

  expect(await screen.findByRole("alert")).toHaveTextContent("This page stopped working");
  expect(screen.getByRole("button", { name: "Reload" })).toBeInTheDocument();
  expect(screen.queryByText(/Unexpected Application Error|dynamically imported/)).toBeNull();

  await userEvent.click(screen.getByRole("link", { name: "Account settings" }));
  expect(await screen.findByText("Settings page")).toBeInTheDocument();
});
