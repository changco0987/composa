import { cssVariables, type TokenDocument } from "@composa/schemas";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { buildSrcdoc } from "../../../shared/PreviewFrame.tsx";
import { Card, HowTo } from "../../../shared/ui.tsx";
import { describe, elementLabel, tokenMatcher, type ElementSpec, type ResolvedToken } from "../specs.ts";

const MAX_ELEMENTS = 60;
const SKIP = new Set(["STYLE", "META", "SCRIPT", "LINK", "BR", "TEMPLATE", "HEAD", "TITLE", "NOSCRIPT"]);
// Probe defaults a token can't plausibly equal: a token whose var() is invalid falls back to these, and is skipped.
const BASE = { color: "rgb(1, 2, 3)", fontSize: "1.25px" };
// A tag and !important inline styles that the design system's own CSS can't select or override, so probes read true values.
const PROBE_TAG = "composa-probe";
const probeStyle = (extra: string) => `all: initial !important; display: block !important; position: absolute !important; visibility: hidden !important; ${extra}`;

/** Each token's computed value, read from probe elements inside the measured document. */
function resolveTokens(d: Document, doc: TokenDocument): ResolvedToken[] {
  const root = d.createElement(PROBE_TAG);
  root.style.cssText = probeStyle(`color: ${BASE.color} !important; font-size: ${BASE.fontSize} !important;`);
  d.body.append(root);
  const out: ResolvedToken[] = [];
  const view = d.defaultView!;
  try {
    for (const v of cssVariables(doc)) {
      const read = (prop: "color" | "width" | "box-shadow" | "font-size", kind: ResolvedToken["kind"], skip: string) => {
        const el = d.createElement(PROBE_TAG);
        // color and font-size inherit from root when the var() is invalid; all: initial would reset them to defaults instead.
        el.style.cssText = probeStyle(`color: inherit !important; font-size: inherit !important; ${prop}: var(${v.name}) !important;`);
        root.append(el);
        const value = view.getComputedStyle(el).getPropertyValue(prop);
        if (value && value !== skip) out.push({ name: v.name.slice(2), kind, value });
      };
      if (v.kind === "color") read("color", "color", BASE.color);
      else if (v.kind === "spacing" || v.kind === "radius") { if (!/\d(em|%)\s*$/.test(v.value) || /rem\s*$/.test(v.value)) read("width", v.kind, "0px"); }
      else if (v.kind === "shadow") read("box-shadow", "shadow", "none");
      // em and % font sizes depend on the parent element, so they can't be matched globally.
      else if (v.kind === "text" && !/--(line-height|letter-spacing|font-weight)$/.test(v.name) && (!/\d(em|%)\s*$/.test(v.value) || /rem\s*$/.test(v.value))) read("font-size", "text", BASE.fontSize);
    }
  } finally {
    root.remove();
  }
  return out;
}

function measure(d: Document, doc: TokenDocument): ElementSpec[] {
  const match = tokenMatcher(resolveTokens(d, doc));
  const view = d.defaultView!;
  const out: ElementSpec[] = [];
  for (const el of Array.from(d.body.querySelectorAll("*"))) {
    if (out.length > MAX_ELEMENTS) break; // one extra, so the panel knows there are more
    if (SKIP.has(el.tagName)) continue;
    const s = view.getComputedStyle(el);
    const box = el.getBoundingClientRect();
    if (s.display === "none" || s.visibility === "hidden" || box.width === 0 || box.height === 0) continue;
    let depth = 0;
    for (let p = el.parentElement; p && p !== d.body; p = p.parentElement) depth++;
    const hasText = Array.from(el.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
    out.push({ label: elementLabel(el.tagName, Array.from(el.classList)), depth, specs: describe(s, box, hasText, match) });
  }
  return out;
}

/**
 * An invisible copy of the preview, laid over it at the same size, that the page can read to measure elements.
 * Security: sandbox allows same-origin but not scripts, so the HTML still can't run code; the CSP inside buildSrcdoc
 * still blocks every network load. The visible preview keeps its empty sandbox.
 */
export function MeasureFrame({ doc, styles, previewHtml, height, onMeasure }: { doc: TokenDocument; styles: string; previewHtml: string; height: number; onMeasure: (s: ElementSpec[] | null) => void }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const srcDoc = useMemo(() => buildSrcdoc(doc, styles, previewHtml), [doc, styles, previewHtml]);
  const run = useCallback(() => {
    const d = ref.current?.contentDocument;
    if (!d?.body || d.URL !== "about:srcdoc") return; // not loaded yet: the initial about:blank
    try { onMeasure(measure(d, doc)); } catch { onMeasure(null); }
  }, [doc, onMeasure]);
  useEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    const ro = new ResizeObserver(run);
    ro.observe(frame);
    return () => ro.disconnect();
  }, [run]);
  return (
    // SECURITY: never add allow-scripts here. With allow-same-origin, scripts in the user's HTML could reach the app.
    <iframe ref={ref} aria-hidden inert tabIndex={-1} title="" sandbox="allow-same-origin" srcDoc={srcDoc} onLoad={run}
      style={{ height }} className="pointer-events-none invisible absolute inset-x-0 top-0 w-full rounded-xl border border-neutral-200" />
  );
}

export function SpecsCard({ specs: all, editable }: { specs: ElementSpec[] | null; editable: boolean }) {
  if (!all) return null;
  const specs = all.slice(0, MAX_ELEMENTS);
  return (
    <Card>
      <h2 className="mb-1 font-semibold">Specs</h2>
      <p className="mb-3 text-sm text-neutral-600">Measured from the preview above. Next to each value is the token it matches; "no token" marks a value that isn't in the design system.</p>
      <HowTo title="How to build this component">
        <ul>
          <li>Each row is one element of the preview, indented under its parent. <code>button.btn.btn--primary</code> means a <code>&lt;button&gt;</code> with the classes <code>btn</code> and <code>btn--primary</code>.</li>
          <li>Write the same markup and use the token named next to each value, for example <code>border-radius: var(--radius-md)</code>. Then your component matches even when the tokens change.</li>
          <li>Sizes are as shown at the current preview width; elements that stretch get wider on larger screens.</li>
          {editable && <li>The exact CSS is in <strong>Shared styles</strong>, and the markup is in the component's <strong>Preview HTML</strong> (Edit).</li>}
          <li>Elements inside an embedded frame or an SVG icon may be listed as one box.</li>
        </ul>
      </HowTo>
      {specs.length === 0 ? <p className="text-sm text-neutral-500">Nothing visible to measure.</p> : (
        <ul aria-label="Element specs" className="divide-y divide-neutral-200 text-sm">
          {specs.map((e, i) => (
            <li key={i} className="py-2" style={{ paddingLeft: Math.min(e.depth, 6) * 16 }}>
              <code className="font-mono text-[12px] font-semibold text-neutral-900">{e.label}</code>
              <dl className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                {e.specs.map((s) => (
                  <div key={s.label} className="flex gap-1">
                    <dt className="text-neutral-500">{s.label}</dt>
                    <dd className="font-mono text-[12px] text-neutral-900">
                      {s.value}
                      {s.token ? <span className="ml-1 text-accent">· {s.token}</span> : s.checkToken && <span className="ml-1 text-amber-700">· no token</span>}
                    </dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      )}
      {all.length > MAX_ELEMENTS && <p className="mt-2 text-sm text-neutral-500">Showing the first {MAX_ELEMENTS} elements.</p>}
    </Card>
  );
}
