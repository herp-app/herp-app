---
"api": patch
"web": patch
---

admin: 🔐 The role form edits permissions in a matrix instead of a free-typed list: every permission the system registers as a row, grouped by schema (`Content › masterdata › products`, with the bundle and root levels as rows of their own), the actions as columns. A click cycles grant → deny → clear, a broader grant shows as inherited, filter lines hold grants for matching records only, and search, group filter and "granted first" keep long installations readable. The catalogue comes from the new `GET /api/permissions`; workflows register their execute chain (all workflows, a bundle, a workflow, a trigger key) so it can be granted there.

admin: 🐛 A role holding `execute` on a workflow without `read` lost the workflow from its menus, and the trigger button navigated nowhere on click. The menu now carries the workflow as a bare hid (the button asks the api itself, gated by execute), and a menu whose workflow is missing shows a locked button with the reason instead of a dead one; a trigger whose metadata is still loading or failed shows that too.

dev: 🔐 A bare reference hid needs no read rights on the referenced type anymore — an order names its customer to a role without customer rights, a populated customer still needs them. Relations a role must not see are hidden with a field deny on the document that holds them.
