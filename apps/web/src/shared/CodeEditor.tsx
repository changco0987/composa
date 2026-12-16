import { lazy, Suspense } from "react";
import { useTheme } from "./theme.ts";
import { Loading } from "./ui.tsx";

const Monaco = lazy(() => import("./monaco.ts"));

export function CodeEditor({ value, onChange, language, height = 360, readOnly, label }: {
  value: string; onChange?: (v: string) => void; language: "html" | "markdown" | "css" | "json"; height?: number | string; readOnly?: boolean; label: string;
}) {
  const { dark } = useTheme();
  return (
    <div role="group" aria-label={label} className="overflow-hidden rounded-xl border border-neutral-300">
      <Suspense fallback={<Loading label="Loading editor…" />}>
        <Monaco height={height} language={language} theme={dark ? "vs-dark" : "light"} value={value} onChange={(v) => onChange?.(v ?? "")}
          options={{ minimap: { enabled: false }, fontFamily: "'JetBrains Mono Variable', ui-monospace, monospace", fontSize: 13, readOnly, wordWrap: "on", scrollBeyondLastLine: false, ariaLabel: label }} />
      </Suspense>
    </div>
  );
}
