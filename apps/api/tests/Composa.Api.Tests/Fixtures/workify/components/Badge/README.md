# Badge
A pill showing the status of an application or document. The tone carries the meaning, and the word inside always names it.

Source: `src/ui/components/UiBadge.vue` (status mapping in `backoffice/components/StatusBadge.vue`). Static rendition here.

- `tone`: neutral (Draft, Pending document), attention (Pending application, Returned), positive (Accepted, Acknowledged), negative (Declined).
- negative is solid `color-danger` with `color-on-dark` text (6.5:1), like positive is solid `color-success`.
- The consumer supplies the status text.
