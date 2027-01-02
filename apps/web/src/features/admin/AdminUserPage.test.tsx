import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { renderAt, stubApi } from "../../test/renderAt.tsx";
import { AdminUserPage } from "./routes/AdminPages.tsx";

afterEach(() => vi.unstubAllGlobals());

const open = (target: { id?: string; isAdmin?: boolean } = {}, isAdmin = true) => {
  const user = { id: "u2", displayName: "Uma User", email: "uma@example.test", isAdmin: false, serverAdmin: false, emailVerified: true, ...target };
  const sent = stubApi({
    "GET /auth/me": { id: "me", isAdmin },
    [`GET /admin/users/${user.id}`]: { user, designSystems: [], sessions: [], apiKeys: [], passkeys: 0 },
    [`GET /admin/users/${user.id}/activity`]: { items: [], total: 0, page: 1, pageSize: 20 },
    [`POST /admin/users/${user.id}/suspend`]: new Response(null, { status: 204 }),
  });
  renderAt(<AdminUserPage />, "/admin/users/:userId", `/admin/users/${user.id}`);
  return sent;
};
const actions = () => screen.queryAllByRole("button", { name: /^(Suspend|Sign out everywhere|Revoke API keys|Reset sign-in security|Make admin|Remove admin|Delete account)$/ }).map((b) => b.textContent);

it("shows nothing about an account to someone who isn't an admin", async () => {
  open({}, false);
  await screen.findByText("The backoffice is for admins only.");
  expect(screen.queryByText("uma@example.test")).toBeNull();
});

it("offers no actions on your own account", async () => {
  open({ id: "me" });
  await screen.findByText(/This is you/);
  await waitFor(() => expect(actions()).toEqual([]));
});

it("only lets you remove the admin role from another admin", async () => {
  open({ isAdmin: true });
  await screen.findByText("Admins can't act on other admins. Remove the admin role first.");
  expect(actions()).toEqual(["Remove admin"]);
});

it("suspends only once a reason is given, and sends it trimmed", async () => {
  const sent = open();
  fireEvent.click(await screen.findByRole("button", { name: "Suspend" }));
  const confirm = () => screen.getAllByRole<HTMLButtonElement>("button", { name: "Suspend", hidden: false }).at(-1)!;
  const reason = screen.getByLabelText("Reason (kept in the admin log)");
  fireEvent.change(reason, { target: { value: "  ab  " } });
  expect(confirm().disabled).toBe(true);
  fireEvent.change(reason, { target: { value: "  spam accounts  " } });
  fireEvent.click(confirm());
  await waitFor(() => expect(sent).toContainEqual({ call: "POST /admin/users/u2/suspend", body: { reason: "spam accounts" } }));
});
