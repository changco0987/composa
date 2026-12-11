import { lazy, Suspense } from "react";
import { Loading } from "./ui.tsx";

const Monaco = lazy(() => import("./monaco.ts"));

export function CodeEditor({ value, onChange, language, height = 360, readOnly, label }: {
  value: string; onChange?: (v: string) => void; language: "html" | "markdown" | "css" | "json"; height?: number | string; readOnly?: boolean; label: string;
}) {
  return (
    <div role="group" aria-label={label} className="overflow-hidden rounded-lg border border-neutral-300">
      <Suspense fallback={<Loading label="Loading editor…" />}>
        <Monaco height={height} language={language} value={value} onChange={(v) => onChange?.(v ?? "")}
          options={{ minimap: { enabled: false }, readOnly, wordWrap: "on", scrollBeyondLastLine: false, ariaLabel: label }} />
      </Suspense>
    </div>
  );
}
