---
"api": minor
"web": minor
---

admin: 🧭 The widgets "Field selector" and "Field selector (multiple)" have a new option "Field types" (`fieldTypes`). With it the list offers only fields of the named types, for example `string` and `reference`. Without it every field is offered, as before.
admin: ⚠️ With "Allow typed paths" a typed path must start with one of the offered fields.
admin: 🧭 The widgets "Field selector" and "Field selector (multiple)" are system only now. The designer no longer offers them, and the api refuses to put them on a field. An app still uses them in the configuration it ships, and a field that has one keeps it.
dev: 🧩 `fieldOptionsOf(entity, fieldTypes?)` in `fieldSelectorPath.ts` reads the type from the field definition, or from the hid when the entity holds only the hid (`Field__string.<hex>`).
