---
"api": patch
"web": patch
---

user: 🏷️ Every record now arrives with the label the API resolves from its entity's reference label template, so lists like "Latest Changes" show "date · calculation number" instead of guessing a field. A label that still falls back to a long field is cut at 160 characters.
dev: every schema carries a reference label template (`SchemaBase.setReferenceLabel`; content schemas take the entity's `defaultReferenceLabel`, a schema with a `label` field defaults to it) and the generic LabelService attaches `_label` in every resolver's single and list reads and to populated references; `getLabel` prefers it after an explicit `labelField` and takes a `maxLength` (160 default, -1 for all). herp-connect's `getLabel`/`labelize` read `_label` too and no longer fetch the entity template or populate on their own.
