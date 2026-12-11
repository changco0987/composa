# Wireframe: Backoffice shell, side nav hidden
Proposal, not built yet: the same shell with the side nav hidden and the main view using the full width.

- The toggle shows `aria-expanded="false"` and the label "Show navigation". Pressing it brings the side nav back.
- The choice is remembered per browser (`localStorage`), so it survives reloads and sign-ins.
- Hiding removes the side nav from the page and the tab order (`hidden`), not just visually.
- The main view keeps its 1280px cap and its cards; only the side nav column goes.
- Focus stays on the toggle after pressing it.
