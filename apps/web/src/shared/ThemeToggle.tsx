import { Monitor, Moon, Sun } from "lucide-react";
import { setThemePref, useTheme, type ThemePref } from "./theme.ts";
import { Button } from "./ui.tsx";

const NEXT: Record<ThemePref, ThemePref> = { system: "light", light: "dark", dark: "system" };
const THEME = { system: { label: "System", Icon: Monitor }, light: { label: "Light", Icon: Sun }, dark: { label: "Dark", Icon: Moon } };

/** `ghost` for toolbars; `secondary` gives a bordered button look (used on the auth pages). */
export function ThemeToggle({ variant = "ghost" }: { variant?: "ghost" | "secondary" }) {
  const { pref } = useTheme();
  const { label, Icon } = THEME[pref];
  return (
    <Button variant={variant} className={variant === "secondary" ? "h-10 px-3.5" : undefined} aria-label={`Theme: ${label}. Switch to ${THEME[NEXT[pref]].label}`} title="Theme" onClick={() => setThemePref(NEXT[pref])}>
      <Icon size={14} />{label}
    </Button>
  );
}
