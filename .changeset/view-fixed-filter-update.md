---
"web": patch
---

user: 🔄 A list with a fixed filter now shows a record that an edit moved into it, without opening the list again: for example a ticket that was just scanned appears in "In the hall". It takes one to three seconds.
dev: 🧩 A view with a fixed filter (its own `defaultFilter` or the `defaultFilter` of its placement) loads again 1 to 3 seconds after an update of a record of its entity that it does not show. Before, only list + detail views did that. Views without a fixed filter are unchanged.
