import { api, type PresenceDto } from "@composa/api-client";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { Avatar } from "../../../shared/Avatar.tsx";

const PING_MS = 15_000; // the API forgets anyone silent for 45 s
const SECTION_NAMES: Record<string, string> = { tokens: "Tokens", components: "Components", docs: "Docs", assets: "Assets", releases: "Releases", compare: "Compare", sharing: "Sharing", people: "People", settings: "Settings", release: "a release" };
const sectionName = (s: string | null) => (s ? SECTION_NAMES[s] ?? s : null);

// Open presence headers per design system. "Leaving" is sent only when the last one goes away, and a tick later,
// so a remount (React StrictMode, layout switch) doesn't send a goodbye that lands after the next ping.
const open = new Map<string, number>();

/** Tells the server we're here (pinging while the tab is visible) and lists who else is. */
function usePresence(id: string, section: string | null) {
  useEffect(() => {
    const leave = () => api.designSystems.leave(id);
    open.set(id, (open.get(id) ?? 0) + 1);
    addEventListener("pagehide", leave);
    return () => {
      removeEventListener("pagehide", leave);
      open.set(id, open.get(id)! - 1);
      setTimeout(() => { if (!open.get(id)) leave(); }, 0);
    };
  }, [id]);
  return useQuery({
    queryKey: ["presence", id, section],
    queryFn: () => api.designSystems.heartbeat(id, section),
    refetchInterval: PING_MS,
    refetchIntervalInBackground: false, // a hidden tab stops pinging, so its user drops off the list
    retry: false,
  });
}

export function PresenceStack({ id, section, max = 4 }: { id: string; section: string | null; max?: number }) {
  const people: PresenceDto[] = usePresence(id, section).data ?? [];
  if (people.length === 0) return null;
  const shown = people.slice(0, max);
  const label = people.map((p) => `${p.displayName}${p.section ? ` (${sectionName(p.section)})` : ""}`).join(", ");
  return (
    <div className="flex animate-fade items-center gap-2" role="group" aria-label={`Also here: ${label}`}>
      <div className="flex -space-x-2">
        {shown.map((p) => (
          <span key={p.userId} title={`${p.displayName}${p.section ? ` · ${sectionName(p.section)}` : ""}`} className="relative rounded-full ring-2 ring-canvas">
            <Avatar userId={p.userId} name={p.displayName} version={p.avatarVersion} size={28} />
            <span aria-hidden className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full bg-green-600 ring-2 ring-canvas" />
          </span>
        ))}
        {people.length > max && <span title={label} className="grid size-7 place-items-center rounded-full bg-neutral-200 text-[11px] font-semibold text-neutral-700 ring-2 ring-canvas">+{people.length - max}</span>}
      </div>
      <span className="hidden text-xs text-neutral-500 sm:inline">{people.length === 1 ? `${people[0].displayName} is here` : `${people.length} others here`}</span>
    </div>
  );
}
