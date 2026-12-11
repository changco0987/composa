import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { expect, it } from "vitest";

const root = import.meta.dirname;
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });

it("no feature imports from another feature", () => {
  const bad: string[] = [];
  for (const feature of readdirSync(root).filter((f) => statSync(join(root, f)).isDirectory())) {
    for (const file of walk(join(root, feature)).filter((f) => /\.tsx?$/.test(f))) {
      for (const m of readFileSync(file, "utf8").matchAll(/from\s+["'](\.[^"']*)["']/g)) {
        const target = resolve(dirname(file), m[1]);
        if (target.startsWith(root + sep) && target.slice(root.length + 1).split(sep)[0] !== feature) bad.push(`${file}: ${m[1]}`);
      }
    }
  }
  expect(bad).toEqual([]);
});
