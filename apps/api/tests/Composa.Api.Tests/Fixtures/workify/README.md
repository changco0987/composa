# Workify

> **Draft.** Gathered from the existing Workify frontend (`changco0987/workify-frontend`, `main@e76b28d`). It records what the app already does and has not been reviewed as a standard yet. Items marked **FLAG** are gaps found while gathering it.

Workify is a job-application portal with two surfaces: the **applicant app** (`/app/`), where people register, fill an application and upload documents, and the **Backoffice** (`/backoffice/app/`), where HR heads and department heads review, decide and transfer applications. Both share one UI kit (`src/ui/`) and one token file (`src/ui/tokens.css`, Tailwind v4 `@theme`).

## Visual foundations

- **One brand colour, used sparingly.** `color-primary` (maroon #7b1113) marks the action: primary buttons, the selected tab, links. The nav bar uses the darker `color-nav` so chrome recedes behind actions.
- **Quiet, flat surfaces.** The page is `color-canvas-parchment`; content sits on `color-canvas` cards with a 1px `color-hairline` border and `radius-lg`. No shadows on UI. `shadow-product` is the only shadow and is not used on chrome.
- **Shape carries meaning.** Things you press or type into are rectangles with `radius-sm`: buttons, text fields, alerts. Pills (`radius-pill`) are for statuses and choices you read: badges, tabs and switches. Containers (cards and dialogs) use `radius-lg`, so corners step down from the card (18px) to the controls inside it (8px).
- **Status is never colour alone.** Badges carry the status word. Error alerts add a ⚠ icon, and success alerts add screen-reader text.
  - `color-success` means accepted.
  - `color-attention` (with `color-ink` text) means pending or returned.
  - `color-danger` means declined or an error. It is deliberately a different red from the maroon primary.
- **Focus is always visible:** a 2px `color-primary-focus` outline with a 2px offset on every focusable element (`base.css`).
- **Touch targets** are at least 44px tall (`min-h-11`) for buttons, tabs, fields and checkboxes.

## Typography

Two system stacks: `display` (SF Pro Display → system-ui → Inter) for h1–h3, and `text` (SF Pro Text → system-ui → Inter) for everything else. No font files are shipped, because the app uses the device's system font.

| Style | Use |
|---|---|
| `display-lg` 40/600 | page titles |
| `display-md` 34/600 | section heads |
| `tagline` 21/600 | card and dialog titles |
| `body` 17/400 | default text, field values, primary buttons |
| `caption-strong` 14/600 | field labels, badges, tabs |
| `caption` 14/400 | hints, alerts |
| `nav-link` 12/400 | global nav |

Display sizes carry a slight negative tracking. Keep it at 17px and above, and never apply it at 12px or below.

## Layout

- The main column is at most 1068px wide in the applicant app and 1280px in the Backoffice (with a sidebar). Legal pages are 720px wide, auth cards 420px and dialogs 480px.
- Gutters are `space-4`, and card padding is `space-6`.
- The spacing steps come from Tailwind's default 4px scale. They are not tokens in code yet (**FLAG**).

## Status mapping

| Status | Badge tone |
|---|---|
| Draft | neutral |
| Pending (document) | neutral |
| Pending (application) | attention |
| Returned | attention |
| Accepted | positive |
| Acknowledged | positive |
| Declined | negative |

## Voice

Plain and direct: "Sign in", "Submit application", "Return for changes". Errors say what to do next. Field hints are one short sentence.

## Iconography and logos

There is no icon set in the app yet. The UI uses text plus a few Unicode glyphs (⚠ in error alerts). **Proposed:** six line icons for table row actions (Open, Accept, Decline, Transfer, Delete, Edit), 20px on a 20-unit grid, 1.6px stroke, round caps, `currentColor`, always with an `aria-label` and tooltip. See "Wireframe: row actions as icons". The only mark is the favicon: a white "W" on a `color-primary` square with a 7/32 corner radius (`assets/Logos`). No full wordmark exists yet (**FLAG**). Until one does, set the name in the `display` face.

## Not synced / open items

- **Components** are Vue 3 single-file components. This system holds **static HTML renditions** of eight of them (`components/bundle.css`), not the live library: Button, Badge, Alert, Card, TextField, Switch, Tabs, GlobalNav. The rest are listed but not rendered:
  - Checkbox, RadioGroup, Select, Textarea, FileField and SearchField;
  - Dialog, Confirm, Table, Pagination, Stepper and Timeline;
  - BarChart, HBarChart and PyramidChart;
  - AuthLayout.
- **Unused palette.** These tokens were inherited from the Apple-derived reference and are barely used: `color-surface-tile-1`…`3`, `color-surface-black`, `color-navy` and `color-surface-pearl`. Decide whether to keep them.
- **FLAG: contrast.**
  - `color-ink-muted-48` is 4.29:1 on canvas and 3.94:1 on parchment. It is below the 4.5:1 minimum but is used for hint text.
  - The text-field border (`color-hairline-soft`) and the switch's off track (`color-surface-chip-translucent`) are below the 3:1 minimum for control boundaries.
