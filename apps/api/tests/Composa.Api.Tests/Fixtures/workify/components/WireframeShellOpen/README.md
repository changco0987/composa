# Wireframe: Backoffice shell, side nav shown
Proposal, not built yet: the Backoffice shell with a carded side nav and carded main view on the `color-canvas-parchment` page.

- **Toggle** sits at the left of the global nav: a 44×44 icon button with `aria-controls="sidenav"`, `aria-expanded="true"` and the label "Hide navigation".
- **Side nav** is a card (`color-canvas`, 1px `color-hairline`, `radius-lg`), 240px wide, sticky under the global nav. It starts with the scope title (`tagline`), then the role's links. The current page gets `aria-current="page"`, a `color-canvas-parchment` fill and semibold text, as today. Settings links sit under a small group label, with `color-divider-soft` rules between groups.
- **Main view** is a column of cards. The page header card holds the title (`display-md`), a one-line description, the status tabs and the search. The table card follows (see "Wireframe: table card").
- Gutters are `space-4` between the side nav, the cards and the page edge. The width stays capped at 1280px.
- Links stay text only: there is no icon set (see README, Iconography).
