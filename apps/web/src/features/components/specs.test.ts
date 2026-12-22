import { describe as group, expect, it } from "vitest";
import { describe, elementLabel, shorthand, tokenMatcher, type Computed } from "./specs.ts";

const match = tokenMatcher([
  { name: "color-primary", kind: "color", value: "rgb(79, 70, 229)" },
  { name: "color-white", kind: "color", value: "rgb(255, 255, 255)" },
  { name: "color-on-primary", kind: "color", value: "rgb(255, 255, 255)" },
  { name: "space-2", kind: "spacing", value: "8px" },
  { name: "space-4", kind: "spacing", value: "16px" },
  { name: "radius-md", kind: "radius", value: "8px" },
  { name: "text-body", kind: "text", value: "16px" },
  { name: "shadow-sm", kind: "shadow", value: "rgba(0, 0, 0, 0.08) 0px 1px 2px 0px" },
]);

const base: Computed = {
  display: "block", paddingTop: "0px", paddingRight: "0px", paddingBottom: "0px", paddingLeft: "0px", rowGap: "normal", columnGap: "normal",
  borderTopLeftRadius: "0px", borderTopRightRadius: "0px", borderBottomRightRadius: "0px", borderBottomLeftRadius: "0px",
  borderTopWidth: "0px", borderTopStyle: "none", borderTopColor: "rgb(0, 0, 0)", backgroundColor: "rgba(0, 0, 0, 0)", color: "rgb(0, 0, 0)",
  boxShadow: "none", fontSize: "16px", fontWeight: "400", lineHeight: "24px", fontFamily: "Inter, sans-serif",
};
const byLabel = (specs: ReturnType<typeof describe>) => Object.fromEntries(specs.map((s) => [s.label, s]));

group("tokenMatcher", () => {
  it("prefers the kind that fits the property", () => {
    expect(match("radius", "8px")).toBe("radius-md");
    expect(match("spacing", "8px")).toBe("space-2");
    expect(match("radius", "16px")).toBe("space-4"); // a radius may reuse a spacing token
    expect(match("length", "8px")).toBeUndefined();
    expect(match("color", "rgb(1, 2, 3)")).toBeUndefined();
  });
});

group("describe", () => {
  it("lists a button's specs with the matching tokens", () => {
    const s = byLabel(describe({ ...base, display: "inline-flex", paddingTop: "8px", paddingBottom: "8px", paddingLeft: "16px", paddingRight: "16px",
      borderTopLeftRadius: "8px", borderTopRightRadius: "8px", borderBottomRightRadius: "8px", borderBottomLeftRadius: "8px",
      backgroundColor: "rgb(79, 70, 229)", color: "rgb(255, 255, 255)", boxShadow: "rgba(0, 0, 0, 0.08) 0px 1px 2px 0px", rowGap: "8px", columnGap: "8px" },
    { width: 120.4, height: 40 }, true, match));
    expect(s.Size.value).toBe("120 × 40");
    expect(s.Padding).toMatchObject({ value: "8px 16px", token: "space-2 space-4" });
    expect(s.Gap.token).toBe("space-2");
    expect(s.Radius.token).toBe("radius-md");
    expect(s.Background.token).toBe("color-primary");
    expect(s["Text colour"].token).toBe("color-white / color-on-primary");
    expect(s["Font size"].token).toBe("text-body");
    expect(s.Shadow.token).toBe("shadow-sm");
    expect(s.Font.value).toBe("400 · line height 24px · Inter");
  });

  it("treats any zero-alpha colour as no background", () => {
    for (const bg of ["rgba(0, 0, 0, 0)", "rgb(0 0 0 / 0)", "oklch(0.5 0.1 20 / 0)", "transparent"])
      expect(describe({ ...base, backgroundColor: bg }, { width: 1, height: 1 }, false, match).map((x) => x.label)).toEqual(["Size"]);
    expect(describe({ ...base, backgroundColor: "rgba(0, 0, 0, 0.5)" }, { width: 1, height: 1 }, false, match).map((x) => x.label)).toContain("Background");
  });

  it("leaves out empty properties and text specs for elements without text", () => {
    expect(describe(base, { width: 10, height: 10 }, false, match).map((x) => x.label)).toEqual(["Size"]);
  });

  it("flags values without a token", () => {
    const s = byLabel(describe({ ...base, backgroundColor: "rgb(1, 2, 3)", paddingTop: "7px", paddingRight: "7px", paddingBottom: "7px", paddingLeft: "7px" }, { width: 1, height: 1 }, false, match));
    expect(s.Background).toMatchObject({ token: undefined, checkToken: true });
    expect(s.Padding.token).toBeUndefined();
  });

  it("shows a transparent border without asking for a token", () => {
    const s = byLabel(describe({ ...base, borderTopWidth: "1px", borderTopStyle: "solid", borderTopColor: "rgba(0, 0, 0, 0)" }, { width: 1, height: 1 }, false, match));
    expect(s.Border).toEqual({ label: "Border", value: "1px solid transparent", checkToken: false });
  });
});

it("shorthand and labels", () => {
  expect(shorthand("1px", "1px", "1px", "1px")).toBe("1px");
  expect(shorthand("1px", "2px", "1px", "2px")).toBe("1px 2px");
  expect(shorthand("1px", "2px", "3px", "2px")).toBe("1px 2px 3px");
  expect(shorthand("1px", "2px", "3px", "4px")).toBe("1px 2px 3px 4px");
  expect(elementLabel("BUTTON", ["btn", "btn--primary"])).toBe("button.btn.btn--primary");
  expect(elementLabel("DIV", ["a", "b", "c", "d"])).toBe("div.a.b.c…");
});
