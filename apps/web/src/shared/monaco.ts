// Bundles Monaco with the app instead of @monaco-editor/react's default jsDelivr download (works offline, no third-party code at runtime).
import * as monaco from "monaco-editor";
import { loader } from "@monaco-editor/react";
import { TokenDocumentSchema } from "@composa/schemas";
import { z } from "zod";
import { hintContext, hintsByModel } from "./editorHints.ts";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";
import JsonWorker from "monaco-editor/language/json/json.worker?worker";
import CssWorker from "monaco-editor/language/css/css.worker?worker";
import HtmlWorker from "monaco-editor/language/html/html.worker?worker";

self.MonacoEnvironment = {
  getWorker(_id: string, label: string) {
    if (label === "json") return new JsonWorker();
    if (label === "css") return new CssWorker();
    if (label === "html") return new HtmlWorker();
    return new EditorWorker();
  },
};

loader.config({ monaco });

// ---- Design-system aware suggestions (see editorHints.ts) ----
const KIND_LABEL = { color: "Colour", spacing: "Spacing", radius: "Radius", shadow: "Shadow", font: "Font family", text: "Text style" } as const;

for (const language of ["css", "html"]) {
  monaco.languages.registerCompletionItemProvider(language, {
    triggerCharacters: ["-", "(", '"', "'", " "],
    provideCompletionItems(model, position) {
      const hints = hintsByModel.get(model.uri.toString());
      if (!hints) return { suggestions: [] };
      const before = model.getLineContent(position.lineNumber).slice(0, position.column - 1);
      const ctx = hintContext(before, language);
      if (!ctx) return { suggestions: [] };
      const range = new monaco.Range(position.lineNumber, position.column - ctx.typed.length, position.lineNumber, position.column);
      // incomplete: ask again on every keystroke. Otherwise Monaco keeps filtering the answer it got at the first "-",
      // which can be stale (or empty) when the CSS worker is still starting.
      if (ctx.kind === "class")
        return { incomplete: true, suggestions: (hints.classes ?? []).map((c) => ({ label: c, kind: monaco.languages.CompletionItemKind.Class, insertText: c, range, detail: "Shared styles" })) };
      return {
        incomplete: true,
        suggestions: (hints.variables ?? []).map((v) => ({
          label: v.name, insertText: v.name, range, sortText: `0${v.name}`,
          // Colour kind + the value as documentation makes Monaco draw a swatch.
          kind: v.kind === "color" ? monaco.languages.CompletionItemKind.Color : monaco.languages.CompletionItemKind.Variable,
          detail: `${KIND_LABEL[v.kind]} · ${v.value}`, documentation: v.kind === "color" ? v.value : undefined,
        })),
      };
    },
  });
  monaco.languages.registerHoverProvider(language, {
    provideHover(model, position) {
      const hints = hintsByModel.get(model.uri.toString());
      const line = model.getLineContent(position.lineNumber);
      for (const m of line.matchAll(/--[\w-]+/g)) {
        const start = m.index + 1, end = start + m[0].length;
        if (position.column < start || position.column > end) continue;
        const v = hints?.variables?.find((x) => x.name === m[0]);
        return v ? { range: new monaco.Range(position.lineNumber, start, position.lineNumber, end), contents: [{ value: `**${v.name}**` }, { value: `${KIND_LABEL[v.kind]}: \`${v.value}\`` }] } : null;
      }
      return null;
    },
  });
}

// Raw token JSON: the same rules as the server, so mistakes are underlined and fields are suggested as you type.
monaco.json.jsonDefaults.setDiagnosticsOptions({
  validate: true, allowComments: false, enableSchemaRequest: false,
  schemas: [{ uri: "https://composa.local/tokens.schema.json", fileMatch: ["*tokens.json"], schema: z.toJSONSchema(TokenDocumentSchema, { unrepresentable: "any", io: "input" }) }],
});

export { default } from "@monaco-editor/react";
