import { Upload } from "lucide-react";
import { useId, useRef, useState, type DragEvent } from "react";

/** A file picker you can also drop a file on. The input stays a real, labelled file input for keyboards and screen readers. */
export function Dropzone({ label, hint, accept, file, onFile, disabled }: {
  label: string; hint: string; accept: string; file: File | null; onFile: (f: File) => void; disabled?: boolean;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const drop = (e: DragEvent) => {
    e.preventDefault(); setOver(false);
    const f = e.dataTransfer.files?.[0];
    if (f && !disabled) onFile(f);
  };
  return (
    <div
      onDragOver={(e) => { e.preventDefault(); if (!disabled) setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}
      onClick={() => !disabled && input.current?.click()}
      className={`flex cursor-pointer flex-col focus-within:ring-2 focus-within:ring-accent focus-within:ring-offset-2 items-center gap-1 rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors ${over ? "border-accent bg-neutral-50" : "border-neutral-300 hover:border-neutral-400"} ${disabled ? "cursor-default opacity-60" : ""}`}>
      <Upload size={20} className="text-neutral-500" aria-hidden />
      <label htmlFor={id} className="cursor-pointer text-sm font-medium" onClick={(e) => e.stopPropagation()}>{label}</label>
      <p id={hintId} className="text-xs text-neutral-500">{file ? <span className="font-medium text-neutral-800">{file.name}</span> : hint}</p>
      <input ref={input} id={id} aria-describedby={hintId} type="file" accept={accept} className="sr-only" disabled={disabled}
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ""; }} />
    </div>
  );
}
