import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { applyTheme, getThemePref, setThemePref } from "./theme.ts";
import { ThemeToggle } from "./ThemeToggle.tsx";

afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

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

it("keeps working when storage is blocked", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new DOMException("blocked", "SecurityError"); });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("blocked", "SecurityError"); });
  expect(() => applyTheme()).not.toThrow();
  setThemePref("dark");
  expect(getThemePref()).toBe("dark");
  expect(document.documentElement).toHaveClass("dark");
  setThemePref("system");
});
