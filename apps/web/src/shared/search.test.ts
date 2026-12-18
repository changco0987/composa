import { describe, expect, it } from "vitest";
import { searchItems, type SearchItem } from "./search.ts";

const item = (label: string, group = "G", keywords?: string): SearchItem => ({ id: label, label, group, to: "/", keywords });

describe("searchItems", () => {
  it("ranks prefix, then word start, then anywhere, and needs every word", () => {
    const items = [item("Background color"), item("Color primary"), item("Text-color"), item("Discolor")];
    expect(searchItems(items, "color").map((i) => i.label)).toEqual(["Color primary", "Background color", "Text-color", "Discolor"]);
    expect(searchItems(items, "color prim").map((i) => i.label)).toEqual(["Color primary"]);
    expect(searchItems(items, "zzz")).toEqual([]);
  });
  it("matches keywords, limits each group and groups by best match", () => {
    const items = [item("Settings", "Pages", "rename delete"), item("a1", "A"), item("a2", "A"), item("a3", "A"), item("Delete me", "Docs")];
    expect(searchItems(items, "delete").map((i) => i.label)).toEqual(["Delete me", "Settings"]);
    expect(searchItems(items, "a", 2).filter((i) => i.group === "A")).toHaveLength(2);
  });
  it("treats regex characters in the query literally", () => {
    expect(searchItems([item("a.b (c)")], "(c)")).toHaveLength(1);
  });
});
