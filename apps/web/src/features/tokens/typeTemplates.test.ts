import { emptyTokenDocument, validateTokenDocument } from "@composa/schemas";
import { expect, it } from "vitest";
import { applyTypeTemplate, TYPE_TEMPLATES } from "./typeTemplates.ts";

it("every template produces a valid document, alone and all together", () => {
  const all = emptyTokenDocument("t");
  for (const t of TYPE_TEMPLATES) {
    const doc = emptyTokenDocument("t");
    expect(applyTypeTemplate(doc, t).skipped).toBe(0);
    expect(validateTokenDocument(doc)).toEqual([]);
    applyTypeTemplate(all, t);
  }
  expect(validateTokenDocument(all)).toEqual([]);
});

it("skips names already in use and keeps existing families", () => {
  const doc = emptyTokenDocument("t");
  doc.spacing!.tokens.push({ name: "body", value: "4px" });
  doc.type!.families = { sans: "Inter" };
  const r = applyTypeTemplate(doc, TYPE_TEMPLATES[0]);
  expect(r.skipped).toBe(1);
  expect(doc.type!.families.sans).toBe("Inter");
  expect(validateTokenDocument(doc)).toEqual([]);
});
