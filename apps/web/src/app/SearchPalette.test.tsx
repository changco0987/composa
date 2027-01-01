import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { SearchButton } from "./SearchPalette.tsx";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// The server only lets members list a design system's people, so search must not send anyone else there.
it.each([["reader", 0], ["viewer", 1]])("offers People to a %s %i time(s)", async (myRole, times) => {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    const body = url.endsWith("/design-systems/d1") ? { id: "d1", name: "Acme", myRole, latestRelease: 1 }
      : url.includes("/releases/1") ? { snapshot: { components: [], docs: [], tokens: {} } } : [];
    return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
  }));
  Element.prototype.scrollIntoView = () => {};
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/ds/d1/v/1/tokens"]}>
        <Routes><Route path="/ds/:id/*" element={<SearchButton />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Search or run a command" }));
  await screen.findByRole("option", { name: "Assets" });
  expect(screen.queryAllByRole("option", { name: "People" })).toHaveLength(times);
});
