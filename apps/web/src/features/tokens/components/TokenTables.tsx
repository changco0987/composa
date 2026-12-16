import { contrastRatio, parseColor, type Rgb, type Token, type TokenDocument } from "@composa/schemas";
import { Plus, Trash2 } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { Badge, Button, Input } from "../../../shared/ui.tsx";

type Cat = "color" | "spacing" | "radius" | "shadow";
export type Patch = (fn: (d: TokenDocument) => void) => void;
/** Which fields currently show an error, and how a field reports that the user has left it. */
export interface Check { invalid: (path: string) => boolean; touch: (path: string) => void }
export const checkProps = (c: Check | undefined, path: string) => ({ "aria-invalid": c?.invalid(path) || undefined, onBlur: () => c?.touch(path) });

const th = "px-2 pb-2 text-left text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-500";

export function Tokens({ doc, cat, readOnly, patch, check, sample, extra }: {
  doc: TokenDocument; cat: Cat; readOnly: boolean; patch: Patch; check?: Check;
  sample: (t: Token, i: number) => ReactNode; extra?: (t: Token) => ReactNode;
}) {
  const tokens = doc[cat]?.tokens ?? [];
  const edit = (i: number, p: Partial<Token>) => patch((d) => { d[cat]!.tokens[i] = { ...d[cat]!.tokens[i], ...p }; });
  return (
    <div>
      <table className="rtable w-full text-sm">
        <thead><tr><th className={th}>Sample</th><th className={th}>Name</th><th className={th}>Value</th><th className={th}>Usage</th>{extra && <th className={th}>Contrast</th>}<th className={th}><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>
          {tokens.map((t, i) => (
            <tr key={i} className="border-t border-neutral-200 align-top animate-fade">
              <td className="px-2 py-2" data-label="Sample">{sample(t, i)}</td>
              <td className="px-2 py-2" data-label="Name"><Input aria-label={`Name of ${t.name || "new token"}`} value={t.name} readOnly={readOnly} {...checkProps(check, `${cat}.tokens.${i}.name`)} onChange={(e) => edit(i, { name: e.target.value })} /></td>
              <td className="px-2 py-2" data-label="Value"><Input aria-label={`Value of ${t.name || "new token"}`} value={t.value} readOnly={readOnly} {...checkProps(check, `${cat}.tokens.${i}.value`)} onChange={(e) => edit(i, { value: e.target.value })} /></td>
              <td className="px-2 py-2" data-label="Usage"><Input aria-label={`Usage of ${t.name || "new token"}`} value={t.usage ?? ""} readOnly={readOnly} {...checkProps(check, `${cat}.tokens.${i}.usage`)} onChange={(e) => edit(i, { usage: e.target.value })} /></td>
              {extra && <td className="px-2 py-2" data-label="Contrast">{extra(t)}</td>}
              <td className="px-2 py-2">{!readOnly && <Button variant="ghost" aria-label={`Remove ${t.name || "token"}`} onClick={() => patch((d) => { d[cat]!.tokens.splice(i, 1); })}><Trash2 size={14} /></Button>}</td>
            </tr>
          ))}
          {tokens.length === 0 && <tr><td colSpan={6} className="px-2 py-3 text-neutral-500">No tokens.</td></tr>}
        </tbody>
      </table>
      {!readOnly && <Button className="mt-3" onClick={() => patch((d) => { (d[cat] ??= { tokens: [] }).tokens.push({ name: "", value: "" }); })}><Plus size={14} />Add token</Button>}
    </div>
  );
}

// Only real colours reach the app's own DOM: a value like url(https://…) would make every viewer's browser fetch it.
const isColor = (v: string) => typeof CSS !== "undefined" && CSS.supports?.("color", v) === true && !/url\(/i.test(v);
const hex = (rgb: Rgb) => "#" + rgb.map((c) => c.toString(16).padStart(2, "0")).join("");
let ctx: CanvasRenderingContext2D | null | undefined;
/** Starting colour for the native picker (it only takes #rrggbb). Other CSS colours are rendered to one pixel and read back; alpha is dropped. */
export function toPickerHex(value: string): string {
  const rgb = parseColor(value);
  if (rgb) return hex(rgb);
  if (!isColor(value) || /var\(/i.test(value)) return "#000000"; // var() passes CSS.supports but a canvas ignores it
  ctx ??= Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
  if (!ctx) return "#000000";
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillStyle = "#000"; // an unaccepted value would otherwise keep the previous row's colour
  ctx.fillStyle = value;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return hex([r, g, b]);
}
type TableProps = { doc: TokenDocument; readOnly: boolean; patch: Patch; check?: Check };
export function ColorTable({ doc, readOnly, patch, check }: TableProps) {
  const bg = doc.color?.tokens.find((t) => t.name === "color-canvas")?.value ?? "#ffffff";
  return (
    <Tokens doc={doc} cat="color" readOnly={readOnly} patch={patch} check={check}
      sample={(t, i) => (
        <div className="flex items-center gap-1">
          <span aria-hidden className="inline-block h-6 w-6 rounded border border-neutral-300" style={{ background: isColor(t.value) ? t.value : undefined }} />
          {!readOnly && (
            <input type="color" aria-label={`Pick colour for ${t.name || "new token"}`} value={toPickerHex(t.value)}
              onChange={(e) => patch((d) => { d.color!.tokens[i].value = e.target.value; })} className="h-6 w-6 cursor-pointer" />
          )}
        </div>
      )}
      extra={(t) => {
        const r = contrastRatio(t.value, bg);
        if (r == null) return <span className="text-neutral-400">n/a</span>;
        return <span className="flex items-center gap-1 whitespace-nowrap">{r.toFixed(2)}:1 {r >= 4.5 ? <Badge tone="green">AA</Badge> : <Badge tone="red">Below AA</Badge>}</span>;
      }} />
  );
}

const box = (extra: CSSProperties): CSSProperties => ({ width: 48, height: 32, background: "#e5e5e5", ...extra });
export const SpacingTable = (p: TableProps) =>
  <Tokens {...p} cat="spacing" sample={(t) => <div aria-hidden style={{ width: t.value, maxWidth: 160, height: 12, background: "#6366f1" }} />} />;
export const RadiusTable = (p: TableProps) =>
  <Tokens {...p} cat="radius" sample={(t) => <div aria-hidden style={box({ borderRadius: t.value, border: "1px solid #737373" })} />} />;
export const ShadowTable = (p: TableProps) =>
  <Tokens {...p} cat="shadow" sample={(t) => <div aria-hidden style={box({ background: "#fff", boxShadow: t.value })} />} />;
