import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { PreviewFrame, buildSrcdoc } from "./PreviewFrame.tsx";

const doc = { color: { tokens: [{ name: "color-primary", value: "#7b1113" }] } };

it("renders an iframe with an empty sandbox and no allow-* tokens", () => {
  render(<PreviewFrame doc={doc} styles="" previewHtml="<b>x</b>" height={100} title="p" />);
  const f = screen.getByTitle("p");
  expect(f.getAttribute("sandbox")).toBe("");
  expect(f.outerHTML).not.toMatch(/allow-/);
});

it("srcdoc has the CSP, tokens, styles and html in order", () => {
  const s = buildSrcdoc(doc, ".a{color:red}", "<b>x</b>");
  expect(s).toContain(`http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:"`);
  expect(s).toContain("--color-primary: #7b1113;");
  expect(s.indexOf("--color-primary")).toBeLessThan(s.indexOf(".a{color:red}"));
  expect(s.endsWith("<b>x</b>")).toBe(true);
});

it("escapes </style inside CSS", () => {
  const s = buildSrcdoc(doc, "a{content:'</style><script>alert(1)</script>'}", "");
  expect(s).not.toContain("</style><script>");
  expect(s.match(/<\/style>/g)).toHaveLength(2);
});
