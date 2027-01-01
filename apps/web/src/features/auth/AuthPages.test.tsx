import { fireEvent, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { renderAt, stubApi } from "../../test/renderAt.tsx";
import { LoginPage } from "./routes/AuthPages.tsx";

afterEach(() => vi.unstubAllGlobals());

const signIn = async (url: string, answer: unknown) => {
  const sent = stubApi({ "GET /auth/providers": { google: false }, "POST /auth/login": answer });
  renderAt(<LoginPage />, "/login", url);
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "a@example.test" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "secret-password" } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  return sent;
};
const signedIn = { me: { id: "u1" }, twoFactorRequired: false };

// returnTo comes from the address bar, so it must never send someone to another site.
it.each([
  ["/account/api-keys", "/account/api-keys"],
  ["//evil.example", "/"],
  ["https://evil.example", "/"],
  ["/\\evil.example", "/"],
  ["/\t/evil.example", "/"],
])("after signing in with returnTo=%j goes to %s", async (returnTo, path) => {
  await signIn(`/login?returnTo=${encodeURIComponent(returnTo)}`, signedIn);
  expect((await screen.findByTestId("path")).textContent).toBe(path);
});

it("says the email or password is wrong, not which", async () => {
  await signIn("/login", new Response(JSON.stringify({ title: "Unauthorized" }), { status: 401 }));
  expect((await screen.findByRole("alert")).textContent).toBe("Invalid email or password");
});

it("asks for a code when two-factor is on, and won't send an empty one", async () => {
  await signIn("/login", { me: null, twoFactorRequired: true });
  await screen.findByRole("heading", { name: "Two-factor authentication" });
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Verify" }).disabled).toBe(true);
});
