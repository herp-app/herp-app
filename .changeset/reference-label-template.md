---
"api": minor
"web": minor
---
user: 🏷️ Reference widgets no longer have the setting "Label field". A referenced record shows its own label (the default reference label of its entity). The new setting "Label override" changes it with pills. The search of the picker looks in the fields of that label.
dev: 🏷️ Every reference widget type (reference, referenceBackwards, referenceMultiple) has the optional `labelTemplate` with pills. The reference display called it `template` before. A left over `labelField` or `template` in the configuration of a reference widget is dropped when it loads, so configurations rename `template` to `labelTemplate`. No widget configures a label field any more. `getLabel(item, maxLength?, labelField?)` and `getLabelKey(item, labelField?)` take one only from a caller. The order of a label is the widget's `labelTemplate`, then `_label`, then the local default.
dev: 🏷️ `useReferenceLabeller(template, types?)` is the one hook that labels referenced records, with `types` for a referenceMultiple. `useReferenceEntities(types)` reads the default reference label and the fields of the entities, `useEntityReferenceLabel` is gone. `useMergedDataContext(enabled)` does not listen to the context while `enabled` is false.
