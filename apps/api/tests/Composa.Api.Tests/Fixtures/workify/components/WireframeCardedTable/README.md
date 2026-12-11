# Wireframe: table card
Proposal, not built yet: a table inside a flush card (no inner padding) with a header bar and a footer.

- **Header bar:** the result title and count (`body-strong`), with page actions such as Export at the right as secondary buttons (`radius-sm`, like every button).
- **Table:** the column header row on `color-canvas-parchment`, rows split by `color-divider-soft`, and a `color-surface-pearl` row hover. Sortable headers keep the ▲/▼ marks and `aria-sort`, as `UiTable` does today.
- **Footer:** the range ("1–20 of 128") at the left and the page buttons at the right. The current page is `color-ink`.
- **Actions column:** row actions are icon buttons with tooltips (see "Wireframe: row actions as icons").
- Wide tables scroll sideways inside the card. The card itself never scrolls.
- Empty and loading states show inside the card body, as today.
