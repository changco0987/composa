# Wireframes: Backoffice shell

> UI changes are mocked up here first and built in the app only after review. The cards are in the **Wireframes** group.
>
> **Status:** all five items are built (Backoffice carded layout, side nav toggle, full width; row actions as icons via `UiIconButton`).

## What changes

1. **Carded side nav.** Today the side nav is plain links on the page background. In the proposal it becomes a card, like the rest of the content.
2. **Carded main view.** The page title, tabs and search move into a header card. The content below sits in its own cards.
3. **Carded tables.** The table sits in a card with a header bar (title, count, actions) and a footer (range and pagination). Today the pagination floats below the table.
4. **Row actions as icons.** Open, Accept, Decline, Transfer, Delete and Edit in table rows become 44px icon buttons, each named by `aria-label` and a tooltip. Page-level buttons keep their text.
5. **Hide and show the side nav.** A toggle at the left of the global nav hides or shows the side nav on desktop, and the choice is remembered. On phones the same toggle opens the side nav as a drawer.

## Cards

| Card | Shows |
|---|---|
| Wireframe: Backoffice shell, side nav shown | desktop, default state |
| Wireframe: Backoffice shell, side nav hidden | desktop, full-width main view |
| Wireframe: Backoffice shell on a phone | drawer open, and row cards in place of the table |
| Wireframe: table card | the table card by itself |
| Wireframe: row actions as icons | the icon set, tooltips, hover colours and a disabled action |

## Rules kept

- No shadows on chrome. Cards are flat with a `color-hairline` border.
- Icons only for row actions (a small line set in this proposal). Nav links stay text.
- 44px touch targets, visible focus, and `aria-expanded` on the toggle.
- Status badges keep their words.

## Scope

The change covers the Backoffice shell (`BackofficeShell`), `UiTable`, `UiPagination` and the Backoffice list pages. The applicant app has no side nav. Its pages already sit in single cards, so it stays as it is.
