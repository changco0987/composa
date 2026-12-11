# Tabs
A row of pill tabs that filter a list, with an optional count. The selected tab is filled maroon.

Source: `src/ui/components/UiTabs.vue`. Static rendition here.

- Props: `tabs` [{value, label, count?}], `label` (aria-label), `panelId`, plus `v-model`.
- The arrow keys move between tabs, and selection follows focus.
