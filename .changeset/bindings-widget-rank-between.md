---
"api": minor
"web": minor
"herp-types": minor
---
admin: 🔗 New input widget "Bindings" for `keyValue` fields. Each entry binds a field inside a sibling list of blocks or documents, or inside a single block, to a value from the pill picker. An app or a workflow node resolves these values later.
dev: 🧩 herp-types has the bindings contracts (`IBindings`) and the key helpers `bindingKeyOf`, `parseBindingKey` and `bindingEntriesOf`.
dev: 🧩 herp-types has `rankBetween(before, after)` for fractional ranks. A move or an insert writes one record instead of renumbering the list. It returns `undefined` when no number fits between the two, then the caller renumbers.
