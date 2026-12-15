import { emptyTokenDocument } from "@composa/schemas";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { expect, it, vi } from "vitest";
import { TokensEditor } from "./TokensEditor.tsx";

// The editor's unsaved-changes guard needs a data router.
const inRouter = (el: ReactElement) => render(<RouterProvider router={createMemoryRouter([{ path: "/", element: el }])} />);

it("keeps a new empty token quiet until the field is left or Save is pressed", async () => {
  const user = userEvent.setup();
  const onSave = vi.fn();
  inRouter(<TokensEditor doc={emptyTokenDocument("t")} onSave={onSave} />);
  await user.click(screen.getByRole("button", { name: "Add token" }));
  expect(screen.queryByRole("alert")).toBeNull();

  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(onSave).not.toHaveBeenCalled();
  expect(screen.getByRole("alert")).toHaveTextContent("Color token 1 – Name: Name is required");
  expect(screen.getByLabelText("Name of new token")).toHaveAttribute("aria-invalid", "true");

  await user.type(screen.getByLabelText("Name of new token"), "Primary");
  expect(screen.getByRole("alert")).toHaveTextContent('Color token 1 ("Primary") – Name: Use lowercase letters');
});

it("shows a field's error after the user leaves it", async () => {
  const user = userEvent.setup();
  inRouter(<TokensEditor doc={emptyTokenDocument("t")} onSave={vi.fn()} />);
  await user.click(screen.getByRole("button", { name: "Add token" }));
  await user.click(screen.getByLabelText("Name of new token"));
  await user.tab();
  expect(screen.getByRole("alert")).toHaveTextContent("Name is required");
});

it("forgets touched fields when a row is removed, so the next row is not flagged early", async () => {
  const user = userEvent.setup();
  inRouter(<TokensEditor doc={emptyTokenDocument("t")} onSave={vi.fn()} />);
  await user.click(screen.getByRole("button", { name: "Add token" }));
  await user.click(screen.getByRole("button", { name: "Add token" }));
  await user.click(screen.getAllByLabelText("Name of new token")[0]);
  await user.tab();
  expect(screen.getByRole("alert")).toHaveTextContent("Color token 1 – Name");
  await user.click(screen.getAllByRole("button", { name: "Remove token" })[0]);
  expect(screen.queryByRole("alert")).toBeNull();
});
