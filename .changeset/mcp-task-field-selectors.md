---
"herp-app-mcp": minor
---

admin: 🧭 The AI Task form now offers the fields of the target entity for Output Fields, Filter Fields, Populate and Sort By. Before, every field name had to be typed. Choose the target entity first, the lists are locked until then.
admin: ✍️ Output Fields, Filter Fields and Populate still take a path into a field, for example `customer._label`. Type it and press Enter. The path must start with a field of the target entity. The record's own `_label` and `_hid` can be typed too. Paths that are already stored stay as they are.
admin: ⚠️ Sort By offers top-level fields only. A stored sort path with a dot shows as empty in the form. It is kept until another field is picked.
admin: ⚠️ This version needs a herp core that knows the option "Allow typed paths" of the multiple field selector.
