import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { vi } from "vitest";

/** Answers fetch from a table of "METHOD /path" (without /api or the query string). Returns what was sent. */
export function stubApi(routes: Record<string, unknown>) {
  const sent: { call: string; body: unknown }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const call = `${init?.method ?? "GET"} ${url.replace(/^\/api|\?.*$/g, "")}`;
    sent.push({ call, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const answer = call in routes ? routes[call] : new Response(null, { status: 404 });
    return answer instanceof Response ? answer.clone() : new Response(JSON.stringify(answer), { headers: { "Content-Type": "application/json" } });
  }));
  return sent;
}

const Path = () => <p data-testid="path">{useLocation().pathname}</p>;

/** Renders `element` at `url` on the route `path`. Anywhere else it navigates to shows that address. */
export function renderAt(element: ReactNode, path: string, url: string) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path={path} element={element} />
          <Route path="*" element={<Path />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
