import { tokensToCss, type TokenDocument } from "@composa/schemas";
import { useMemo } from "react";

const CSP = `default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:`;
// Prevents CSS text from closing the <style> element and injecting markup.
const escapeStyle = (css: string) => css.replace(/<\/style/gi, "<\\/style");

export function buildSrcdoc(doc: TokenDocument, styles: string, previewHtml: string): string {
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${CSP}"><style>${escapeStyle(tokensToCss(doc))}</style><style>${escapeStyle(styles)}</style>${previewHtml}`;
}

/** Security boundary: empty sandbox (no scripts, no same-origin) plus CSP inside the document. */
export function PreviewFrame({ doc, styles, previewHtml, height, title }: { doc: TokenDocument; styles: string; previewHtml: string; height: number; title: string }) {
  const srcDoc = useMemo(() => buildSrcdoc(doc, styles, previewHtml), [doc, styles, previewHtml]);
  return <iframe title={title} sandbox="" srcDoc={srcDoc} style={{ height }} className="w-full rounded-xl border border-neutral-200 bg-white" />;
}
