import { expect, it } from "vitest";
import { pageList } from "./components/Pager.tsx";

it("shows first, last and the current page's neighbours, with gaps as …", () => {
  expect(pageList(1, 1)).toEqual([1]);
  expect(pageList(1, 3)).toEqual([1, 2, 3]);
  expect(pageList(1, 10)).toEqual([1, 2, "…", 10]);
  expect(pageList(5, 10)).toEqual([1, "…", 4, 5, 6, "…", 10]);
  expect(pageList(3, 10)).toEqual([1, 2, 3, 4, "…", 10]); // no "…" for a single missing page
  expect(pageList(10, 10)).toEqual([1, "…", 9, 10]);
});
