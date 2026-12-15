import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it } from "vitest";
import { applyTheme } from "./theme.ts";
import { ThemeToggle } from "./ThemeToggle.tsx";

afterEach(() => localStorage.clear());

it("cycles System → Light → Dark, remembers it and sets .dark on <html>", async () => {
  const user = userEvent.setup();
  applyTheme();
  render(<ThemeToggle />);
  const root = document.documentElement;
  await user.click(screen.getByRole("button", { name: /Theme: System/ }));
  expect(localStorage.getItem("composa.theme")).toBe("light");
  expect(root).not.toHaveClass("dark");
  await user.click(screen.getByRole("button", { name: /Theme: Light/ }));
  expect(root).toHaveClass("dark");
  await user.click(screen.getByRole("button", { name: /Theme: Dark/ }));
  expect(localStorage.getItem("composa.theme")).toBeNull();
  expect(root).not.toHaveClass("dark");
});
