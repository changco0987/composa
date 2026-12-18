import { describe, expect, it } from "vitest";
import { classNamesIn, hintContext } from "./editorHints.ts";

describe("classNamesIn", () => {
  it("finds class selectors, not numbers in values or comments", () => {
    expect(classNamesIn(".btn, .btn-primary:hover { padding: 1.5rem } /* .old {} */ @media (min-width: 40em) { .card > .title { x: 0 } }"))
      .toEqual(["btn", "btn-primary", "card", "title"]);
  });
});

describe("hintContext", () => {
  it("suggests variables after var( or -- in CSS, and in HTML only inside style or var()", () => {
    expect(hintContext("  color: var(--col", "css")).toEqual({ kind: "variable", typed: "--col" });
    expect(hintContext("  --", "css")).toEqual({ kind: "variable", typed: "--" });
    expect(hintContext('<div style="gap: var(--', "html")).toEqual({ kind: "variable", typed: "--" });
    expect(hintContext("<p>a -- b", "html")).toBeNull();
    expect(hintContext("  margin: 0 -", "css")).toEqual({ kind: "variable", typed: "-" });
  });
  it("suggests classes inside class attributes", () => {
    expect(hintContext('<button class="btn bt', "html")).toEqual({ kind: "class", typed: "bt" });
    expect(hintContext('<button class="', "html")).toEqual({ kind: "class", typed: "" });
    expect(hintContext('<button class="x">', "html")).toBeNull();
  });
});
