import { lazy, Suspense, useEffect, useRef } from "react";
import { hintsByModel, type EditorHints } from "./editorHints.ts";
import { useTheme } from "./theme.ts";
import { Loading } from "./ui.tsx";

const Monaco = lazy(() => import("./monaco.ts"));

/** `hints` adds design-system suggestions (CSS variables, shared-style classes); `path` names the model, e.g. "tokens.json" turns on token-schema checks. */
export function CodeEditor({ value, onChange, language, height = 360, readOnly, label, hints, path }: {
  value: string; onChange?: (v: string) => void; language: "html" | "markdown" | "css" | "json"; height?: number | string; readOnly?: boolean; label: string;
  hints?: EditorHints; path?: string;
}) {
  const { dark } = useTheme();
  const uri = useRef<string | null>(null);
  const latest = useRef(hints);
  latest.current = hints;
  // Keep the registry current as tokens or styles change; forget the editor when it goes away.
  useEffect(() => { if (uri.current && hints) hintsByModel.set(uri.current, hints); }, [hints]);
  useEffect(() => () => { if (uri.current) hintsByModel.delete(uri.current); }, []);
  return (
    <div role="group" aria-label={label} className="overflow-hidden rounded-xl border border-neutral-300">
      <Suspense fallback={<Loading label="Loading editor…" />}>
        <Monaco height={height} language={language} path={path}
          onMount={(editor) => { uri.current = editor.getModel()?.uri.toString() ?? null; if (uri.current && latest.current) hintsByModel.set(uri.current, latest.current); }} theme={dark ? "vs-dark" : "light"} value={value} onChange={(v) => onChange?.(v ?? "")}
          options={{ minimap: { enabled: false }, fontFamily: "'JetBrains Mono Variable', ui-monospace, monospace", fontSize: 13, readOnly, wordWrap: "on", scrollBeyondLastLine: false, ariaLabel: label }} />
      </Suspense>
    </div>
  );
}
