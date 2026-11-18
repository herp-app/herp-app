---
"api": minor
"web": minor
---

user: 🧹 Values in displays, lists and cards are no longer framed in a grey box. A value shows plainly under or beside its label, as the new detail pages do.
admin: 🗑️ The field design is gone. Displays, forms and views no longer have the setting "Field design" (`defaultFieldDesign`), and slots and field placements no longer have `fieldDesign`. The designers do not offer it any more. A configuration that still has the key loads; the key is ignored and left out on the next save.
dev: 🗑️ Removed: `FieldDesignMode`, `FIELD_DESIGN_MODES` and every `fieldDesign` / `defaultFieldDesign` key in herp-types, the core schemas, the config types and the built-in layouts and displays. The web presentation cascade (`fieldPresentation.tsx`) carries only the label placement and `compact`; `FieldDisplayLabel` never draws a box (`data-field-box` is gone). The system fields of the placement and slot field design are gone with it.
