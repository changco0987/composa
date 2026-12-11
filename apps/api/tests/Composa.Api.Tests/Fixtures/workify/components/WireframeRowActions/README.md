# Wireframe: row actions as icons
Proposal, not built yet: the text actions in table rows (Open, Accept, Decline, Transfer, Delete, Edit) become icon buttons.

- **Size and shape:** 44×44px buttons (the touch target) with a 20px icon, `radius-sm`, no border. Icons are 1.6px line drawings in `currentColor`.
- **Colour:** resting icons are `color-ink-muted-80`. On hover or focus the button gets a `color-canvas-parchment` fill, and the icon turns `color-success` for Accept or `color-danger` for Decline and Delete. Colour is never the only cue: each icon also has its own shape and name.
- **Name:** every icon button has an `aria-label` with the action and the row ("Accept Maria Santos"). The same text shows as a tooltip on hover and keyboard focus (`color-ink` fill, `color-canvas` text, `radius-xs`).
- **Order:** Open first, then the row's allowed actions in a fixed order (Accept, Decline, Transfer, Delete), so each icon always sits in the same place. Actions the row can't take are left out, as today.
- **Disabled:** an action that exists but isn't allowed (a system document's Delete) stays visible in `color-surface-chip-translucent`, and its tooltip says why.
- **Page actions stay text buttons:** Create account, Add document, Export, and the Accept / Decline buttons on the applicant page keep their labels.
- **Phones:** the icons sit in one row at the bottom of each row card (see "Wireframe: table card" and "Backoffice shell on a phone").
