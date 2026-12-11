# Button
The single action control: `primary` (maroon fill) for the main action, `secondary` (maroon outline) for alternatives, `utility` (dark, smaller) for dense tool actions.

Source: `src/ui/components/UiButton.vue`. Static rendition here.

- Props: `variant` primary | secondary | utility (default primary), `type` button | submit, `loading` (sets aria-busy and disables), `disabled`, `block` (full width).
- The consumer supplies the label as the slot.
- Every variant is a rectangle with `radius-sm` (8px), the same corner as text fields and alerts, so a button sits flush beside a field and reads as a smaller step inside a `radius-lg` card.
- One primary per view. At least 44px tall; it presses down to 95% when active.
