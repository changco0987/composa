import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { renderAt, stubApi } from "../../test/renderAt.tsx";
import { SharingPage } from "./routes/SharingPage.tsx";

afterEach(() => vi.unstubAllGlobals());

const person = (id: string, displayName: string, emailVerified = true) => ({ id, userId: id, displayName, email: null, avatarVersion: null, emailVerified, role: "viewer" });
const open = (myRole: string) => {
  const sent = stubApi({
    "GET /design-systems/d1": { id: "d1", myRole, ownerName: "Olive", visibility: "private" },
    "GET /design-systems/d1/members": [person("m1", "Mia Member")],
    "GET /users": [person("m1", "Mia Member"), person("n1", "Nia New", false)],
    "PUT /design-systems/d1/members/n1": person("n1", "Nia New"),
  });
  renderAt(<SharingPage />, "/ds/:id/sharing", "/ds/d1/sharing");
  return sent;
};

it("lets only the owner change who has access", async () => {
  open("editor");
  await screen.findByText("Only the owner (Olive) can change who has access.");
  expect(screen.queryByRole("radio")).toBeNull();
  expect(screen.queryByLabelText("Search by name or full email")).toBeNull();
});

it("offers people who aren't members yet, flags an unproven email, and adds with the chosen role", async () => {
  const sent = open("owner");
  fireEvent.change(await screen.findByLabelText("Search by name or full email"), { target: { value: "ia" } });
  fireEvent.change(screen.getByLabelText("Role for new person"), { target: { value: "editor" } });
  fireEvent.click(await screen.findByRole("button", { name: "Add Nia New" }));
  expect(screen.queryByRole("button", { name: "Add Mia Member" })).toBeNull();
  expect(screen.getByText("Unverified email")).toBeTruthy();
  await waitFor(() => expect(sent).toContainEqual({ call: "PUT /design-systems/d1/members/n1", body: { role: "editor" } }));
});
