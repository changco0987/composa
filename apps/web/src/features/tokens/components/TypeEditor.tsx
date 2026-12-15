import type { TokenDocument } from "@composa/schemas";
import { Plus, Trash2 } from "lucide-react";
import { Button, Input, Select } from "../../../shared/ui.tsx";
import { checkProps, type Check, type Patch } from "./TokenTables.tsx";

const num = (v: string): string | number => (v.trim() !== "" && !isNaN(Number(v)) ? Number(v) : v);

export function TypeEditor({ doc, readOnly, patch, check }: { doc: TokenDocument; readOnly: boolean; patch: Patch; check?: Check }) {
  const families = doc.type?.families ?? {};
  const groups = doc.type?.groups ?? [];
  const ensure = (d: TokenDocument) => (d.type ??= { fonts: [], families: {}, groups: [] });
  const renameFamily = (oldKey: string, newKey: string) => patch((d) => {
    const fam = ensure(d).families ??= {};
    const entries = Object.entries(fam).map(([k, v]) => (k === oldKey ? [newKey, v] : [k, v]));
    d.type!.families = Object.fromEntries(entries);
  });
  return (
    <div className="space-y-6">
      <section aria-label="Font families">
        <h3 className="mb-2 font-semibold">Families</h3>
        {Object.entries(families).map(([key, value], i) => (
          <div key={i} className="mb-1 flex gap-2">
            <Input aria-label={`Family key ${key}`} className="w-40" value={key} readOnly={readOnly} onChange={(e) => renameFamily(key, e.target.value)} />
            <Input aria-label={`Family stack ${key}`} value={value} readOnly={readOnly} onChange={(e) => patch((d) => { ensure(d).families![key] = e.target.value; })} />
            {!readOnly && <Button variant="ghost" aria-label={`Remove family ${key}`} onClick={() => patch((d) => { delete d.type!.families![key]; })}><Trash2 size={14} /></Button>}
          </div>
        ))}
        {!readOnly && <Button onClick={() => patch((d) => { const f = (ensure(d).families ??= {}); f[`family-${Object.keys(f).length + 1}`] = ""; })}><Plus size={14} />Add family</Button>}
      </section>
      <section aria-label="Type styles">
        <h3 className="mb-2 font-semibold">Styles</h3>
        {groups.map((g, gi) => (
          <div key={gi} className="mb-4 rounded-lg border border-neutral-200 bg-white p-3">
            <div className="mb-2 flex gap-2">
              <Input aria-label={`Group name ${gi + 1}`} value={g.name} readOnly={readOnly} {...checkProps(check, `type.groups.${gi}.name`)} onChange={(e) => patch((d) => { d.type!.groups![gi].name = e.target.value; })} />
              <Select aria-label={`Family of group ${g.name || gi + 1}`} className="w-40" value={g.family ?? ""} disabled={readOnly} onChange={(e) => patch((d) => { d.type!.groups![gi].family = e.target.value; })}>
                <option value="">(none)</option>
                {Object.keys(families).map((f) => <option key={f}>{f}</option>)}
              </Select>
              {!readOnly && <Button variant="ghost" aria-label={`Remove group ${g.name}`} onClick={() => patch((d) => { d.type!.groups!.splice(gi, 1); })}><Trash2 size={14} /></Button>}
            </div>
            {g.styles.map((s, si) => {
              const sp = `type.groups.${gi}.styles.${si}`;
              const set = (p: Record<string, unknown>) => patch((d) => { Object.assign(d.type!.groups![gi].styles[si], p); });
              const f = (label: string, key: "fontSize" | "lineHeight" | "letterSpacing" | "fontWeight", conv = false) => (
                <Input aria-label={`${label} of ${s.name || "new style"}`} placeholder={label} className="w-24" readOnly={readOnly} {...checkProps(check, `${sp}.${key}`)}
                  value={String(s[key] ?? "")} onChange={(e) => set({ [key]: conv ? num(e.target.value) : e.target.value })} />
              );
              return (
                <div key={si} className="mb-2 border-t border-neutral-100 pt-2">
                  <div className="flex flex-wrap gap-2">
                    <Input aria-label={`Name of style ${s.name || "new style"}`} className="w-36" value={s.name} readOnly={readOnly} {...checkProps(check, `${sp}.name`)} onChange={(e) => set({ name: e.target.value })} />
                    {f("Font size", "fontSize")}{f("Line height", "lineHeight", true)}{f("Letter spacing", "letterSpacing")}{f("Font weight", "fontWeight", true)}
                    <Input aria-label={`Usage of style ${s.name || "new style"}`} placeholder="Usage" className="min-w-40 flex-1" value={s.usage ?? ""} readOnly={readOnly} {...checkProps(check, `${sp}.usage`)} onChange={(e) => set({ usage: e.target.value })} />
                    {!readOnly && <Button variant="ghost" aria-label={`Remove style ${s.name}`} onClick={() => patch((d) => { d.type!.groups![gi].styles.splice(si, 1); })}><Trash2 size={14} /></Button>}
                  </div>
                  <p className="mt-1 overflow-hidden" style={{ fontFamily: families[g.family ?? ""], fontSize: s.fontSize, lineHeight: s.lineHeight, letterSpacing: s.letterSpacing, fontWeight: s.fontWeight } as React.CSSProperties}>
                    The quick brown fox jumps over the lazy dog
                  </p>
                </div>
              );
            })}
            {!readOnly && <Button onClick={() => patch((d) => { d.type!.groups![gi].styles.push({ name: "", fontSize: "16px" }); })}><Plus size={14} />Add style</Button>}
          </div>
        ))}
        {!readOnly && <Button onClick={() => patch((d) => { (ensure(d).groups ??= []).push({ name: "New group", styles: [] }); })}><Plus size={14} />Add group</Button>}
      </section>
    </div>
  );
}
