import type { ReactNode } from "react";
import { HowTo } from "../../../shared/ui.tsx";

const NAME = <><dt>Name</dt><dd>The token's ID: lowercase letters, numbers and dashes. It becomes a CSS variable with <code>--</code> in front: a token named <code>brand-blue</code> is used as <code>var(--brand-blue)</code> in Shared styles and in a component's HTML. Renaming a token breaks the styles that use the old name.</dd></>;
const USAGE = <><dt>Usage</dt><dd>A note for people: when to use this token and when not to, for example "Primary buttons and links, not body text". It doesn't change the CSS. It's saved with the tokens, shown to everyone who views them, and read by AI assistants connected over MCP.</dd></>;
const SAVE_TEXT = <p>Click <strong>Save</strong> to keep your changes in the draft. Other people see them once you publish a release.</p>;

const lengthHelp = (what: string, example: string, use: string, SAVE: ReactNode) => (
  <HowTo title={`How to use ${what} tokens`}>
    <dl>
      <dt>Sample</dt><dd>A preview of the value.</dd>
      {NAME}
      <dt>Value</dt><dd>{example}</dd>
      {USAGE}
    </dl>
    <p>Use them like this: <code>{use}</code></p>
    {SAVE}
  </HowTo>
);

/** Help for each tab; read-only views (releases) leave out the editing instructions. */
export const tokenHelp = (readOnly: boolean): Record<string, ReactNode> => {
  const SAVE = readOnly ? null : SAVE_TEXT;
  return {
  color: (
    <HowTo title="How to use color tokens">
      <dl>
        <dt>Sample</dt><dd>A swatch of the colour.{!readOnly && " Click the small square next to it to pick a colour."}</dd>
        {NAME}
        <dd>Start with <code>color-</code>, then the role: <code>color-primary</code>, <code>color-text-muted</code>, <code>color-canvas</code> (the page background).</dd>
        <dt>Value</dt><dd>Any CSS colour: <code>#4f46e5</code>, <code>rgb(79 70 229)</code>, <code>oklch(0.55 0.2 270)</code>, or another token, such as <code>var(--color-indigo-600)</code>.</dd>
        {USAGE}
        <dt>Contrast</dt><dd>How readable this colour is as text on <code>color-canvas</code> (white if there's no such token). <strong>AA</strong> means at least 4.5:1, the minimum for normal-size text. Large headings need at least 3:1. Colours below that are still fine for backgrounds, borders and decoration.</dd>
      </dl>
      <p>Use them like this: <code>color: var(--color-text);</code> <code>background: var(--color-primary);</code></p>
      {SAVE}
    </HowTo>
  ),
  type: (
    <HowTo title="How to use typography tokens">
      <dl>
        <dt>Families</dt><dd>The key (for example <code>sans</code>) becomes <code>--font-sans</code>. The stack is a CSS font list: <code>Inter, system-ui, sans-serif</code>.</dd>
        <dt>Groups</dt><dd>Sets of related styles, such as Display or Body. The group's family is used for the preview line.</dd>
        <dt>Style name</dt><dd><code>body</code> becomes <code>--text-body</code> (the font size), plus <code>--text-body--line-height</code>, <code>--text-body--letter-spacing</code> and <code>--text-body--font-weight</code> when those are filled in.</dd>
        <dt>Font size</dt><dd>A CSS length: <code>16px</code> or <code>1rem</code>.</dd>
        <dt>Line height</dt><dd>A number like <code>1.5</code> (times the font size) or a length like <code>24px</code>.</dd>
        <dt>Letter spacing</dt><dd>A length, often in em: <code>-0.01em</code>.</dd>
        <dt>Font weight</dt><dd><code>400</code> regular, <code>500</code> medium, <code>600</code> semibold, <code>700</code> bold.</dd>
        {USAGE}
      </dl>
      <p>Use them like this: <code>font-family: var(--font-sans); font-size: var(--text-body); line-height: var(--text-body--line-height);</code></p>
      {!readOnly && <p><strong>Add from template</strong> adds a ready-made type scale; it skips names you already use.</p>}
      {SAVE}
    </HowTo>
  ),
  spacing: lengthHelp("spacing", "A CSS length: 4px, 8px, 1rem. Keep a steady scale, such as 4, 8, 12, 16, 24, 32.", "padding: var(--space-4); gap: var(--space-2);", SAVE),
  radius: lengthHelp("radius", "A CSS length for rounded corners: 4px, 8px, or 9999px for a pill.", "border-radius: var(--radius-md);", SAVE),
  shadow: lengthHelp("shadow", "A full CSS box-shadow: 0 1px 2px rgb(0 0 0 / 0.08). Separate several shadows with commas.", "box-shadow: var(--shadow-sm);", SAVE),
  raw: (
    <HowTo title="How to edit the raw JSON">
      <p>This is the whole token file. Edit it directly, or paste one in. Press <code>Ctrl+Space</code> for suggestions; mistakes are underlined in red and listed above. When the JSON is valid, the other tabs show your changes, and you can go back to them.</p>
      <p>To bring in tokens from Tokens Studio for Figma, a W3C (DTCG) file, Style Dictionary or CSS variables, use <strong>Import tokens</strong> at the top of the page instead.</p>
      {SAVE}
    </HowTo>
  ),
  };
};
