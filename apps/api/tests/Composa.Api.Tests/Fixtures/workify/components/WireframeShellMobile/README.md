# Wireframe: Backoffice shell on a phone
Proposal, not built yet: below the `md` breakpoint (768px) the side nav becomes a drawer, and table rows become cards.

- The toggle starts closed on every page load. It replaces today's "Menu" button.
- Open, the side nav card slides over the page from the left, 240px wide, on a `rgb(0 0 0 / 0.32)` scrim. No shadow: the scrim does the separating.
- It closes on a link press, on route change, on the scrim, or on Escape. Focus moves into the drawer when it opens and back to the toggle when it closes.
- Each table row becomes a row card: name and status on the first line, the second column and date below, the receipt badge and "Open" last. Bulk actions stay on the detail page.
- Pagination becomes a small card with the range and "Next".
