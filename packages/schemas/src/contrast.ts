export type Rgb = [number, number, number];

/** Parses #rgb, #rrggbb, rgb(), rgba() (comma or space syntax). Alpha is dropped; see parseAlpha. Returns null when unparsable. */
export function parseColor(input: string): Rgb | null {
  const s = input.trim().toLowerCase();
  let m = /^#([0-9a-f]{3})$/.exec(s);
  if (m) return [...m[1]].map((c) => parseInt(c + c, 16)) as Rgb;
  m = /^#([0-9a-f]{6})$/.exec(s);
  if (m) return [0, 2, 4].map((i) => parseInt(m![1].slice(i, i + 2), 16)) as Rgb;
  m = /^rgba?\(\s*([\d.]+)(%?)[\s,]+([\d.]+)(%?)[\s,]+([\d.]+)(%?)(?:\s*[,/]\s*[\d.]+%?)?\s*\)$/.exec(s);
  if (m) {
    const ch = (v: string, pct: string) => Math.min(255, Math.round(pct ? (parseFloat(v) * 255) / 100 : parseFloat(v)));
    return [ch(m[1], m[2]), ch(m[3], m[4]), ch(m[5], m[6])];
  }
  return null;
}

/** Alpha of an rgba()/rgb(... / a) colour, 0–1; 1 when absent. */
export function parseAlpha(input: string): number {
  const m = /[,/]\s*([\d.]+)(%?)\s*\)$/.exec(input.trim());
  if (!m || (input.match(/[\d.]+%?/g) ?? []).length < 4) return 1;
  return Math.min(1, m[2] ? parseFloat(m[1]) / 100 : parseFloat(m[1]));
}

function luminance([r, g, b]: Rgb): number {
  const f = (c: number) => { const x = c / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

/** WCAG contrast ratio of foreground `a` on background `b` (a translucent `a` is blended onto `b`), or null when either can't be parsed. */
export function contrastRatio(a: string, b: string): number | null {
  const fg = parseColor(a), cb = parseColor(b);
  if (!fg || !cb) return null;
  const alpha = parseAlpha(a);
  const ca = fg.map((c, i) => Math.round(c * alpha + cb[i] * (1 - alpha))) as Rgb;
  const [hi, lo] = [luminance(ca), luminance(cb)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
