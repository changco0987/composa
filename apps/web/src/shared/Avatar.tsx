import { api } from "@composa/api-client";
import { useState } from "react";

// Warm, dark-enough backgrounds for white initials (all >= 4.5:1).
const TONES = ["#b83a00", "#7a5c00", "#1f6f52", "#2f5f8a", "#6b4c8a", "#8a3b5c"];
const tone = (id: string) => TONES[[...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % TONES.length];
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "?";

/** Profile picture, or coloured initials when there is none (or it fails to load). */
export function Avatar({ userId, name, version, size = 32, className = "" }: { userId: string; name: string; version?: number | null; size?: number; className?: string }) {
  const url = api.auth.avatarUrl(userId, version);
  const [broken, setBroken] = useState<string | null>(null);
  const style = { width: size, height: size, fontSize: Math.round(size * 0.4) };
  if (url && broken !== url)
    return <img src={url} alt="" width={size} height={size} style={style} onError={() => setBroken(url)} className={`shrink-0 rounded-full bg-neutral-200 object-cover ${className}`} />;
  return <span aria-hidden style={{ ...style, background: tone(userId) }} className={`inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold text-white ${className}`}>{initials(name)}</span>;
}
