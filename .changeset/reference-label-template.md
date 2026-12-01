---
"api": minor
"web": minor
---
user: 🏷️ Reference widgets no longer have the setting "Label field". A referenced record shows its own label (the default reference label of its entity). The new setting "Label override" changes it with pills. The search of the picker looks in the fields of that label.
dev: 🏷️ Every reference widget type (reference, referenceBackwards, referenceMultiple) has the optional `template` with pills. A left over `labelField` in a widget configuration is dropped when it loads. `getLabel(item)` takes no label field any more, and the order of a label is the widget template, then `_label`, then the local default.
dev: 🏷️ `useReferenceLabeller(template, types?)` is the one hook that labels referenced records, with `types` for a referenceMultiple. `useReferenceEntities(types)` reads the default reference label and the fields of the entities, `useEntityReferenceLabel` is gone. `useMergedDataContext(enabled)` does not listen to the context while `enabled` is false.
