# TextField
A labelled single-line input with an optional hint or error.

Source: `src/ui/components/UiTextField.vue`. Static rendition here.

- Props: `label` (required), `type` text | email | password | date | month | tel, `hint`, `error`, `required`, `disabled`, `autocomplete`, `inputmode`, `maxlength`, plus `v-model`.
- The error replaces the hint and is linked through aria-describedby.
- It uses `radius-sm`, not a pill, because forms stack fields.
- **FLAG:** the border (`color-hairline-soft`) and the hint colour are below contrast minimums.
