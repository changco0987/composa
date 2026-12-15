import { Monitor, Moon, Sun } from "lucide-react";
import { setThemePref, useTheme, type ThemePref } from "./theme.ts";
import { Button } from "./ui.tsx";

const NEXT: Record<ThemePref, ThemePref> = { system: "light", light: "dark", dark: "system" };
const THEME = { system: { label: "System", Icon: Monitor }, light: { label: "Light", Icon: Sun }, dark: { label: "Dark", Icon: Moon } };

export function ThemeToggle() {
  const { pref } = useTheme();
  const { label, Icon } = THEME[pref];
  return (
    <Button variant="ghost" aria-label={`Theme: ${label}. Switch to ${THEME[NEXT[pref]].label}`} title="Theme" onClick={() => setThemePref(NEXT[pref])}>
      <Icon size={14} />{label}
    </Button>
  );
}
