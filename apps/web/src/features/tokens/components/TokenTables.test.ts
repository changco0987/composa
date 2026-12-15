import { expect, it } from "vitest";
import { toPickerHex } from "./TokenTables.tsx";

it("gives the colour picker a #rrggbb starting value", () => {
  expect(toPickerHex("#4F46E5")).toBe("#4f46e5");
  expect(toPickerHex("#abc")).toBe("#aabbcc");
  expect(toPickerHex("rgba(0, 0, 0, 0.08)")).toBe("#000000");
  expect(toPickerHex("rgb(255 128 0)")).toBe("#ff8000");
  expect(toPickerHex("")).toBe("#000000");
  expect(toPickerHex("not a colour")).toBe("#000000");
  expect(toPickerHex("var(--brand)")).toBe("#000000");
});
