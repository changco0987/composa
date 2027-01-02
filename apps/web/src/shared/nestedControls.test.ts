import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..");

// A button inside a link is invalid HTML: keyboard users stop on it twice. Style the link with buttonClass() instead.
it("no link wraps a button", () => {
  const bad = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".tsx") && !f.endsWith(".test.tsx"))
    .flatMap((f) => [...readFileSync(join(root, f), "utf8").matchAll(/<(Link|a)\b[^>]*>\s*<Button\b/g)].map((m) => `${f}: ${m[0]}`));
  expect(bad).toEqual([]);
});
