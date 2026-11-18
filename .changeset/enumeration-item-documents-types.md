---
"herp-types": minor
---

dev: 🧩 New types `IEnumerationItem` (`label`, optional `color` and `icon`, open for more item fields) and `EnumerationItemInput` (an item document or the label alone). `IFieldEnumeration.items` is now `{ [key: string]: EnumerationItemInput }` instead of `{ [key: string]: string }`. This breaks code that reads an item as text.
dev: 📚 New helpers in `herp-types/utils`: `toEnumerationItem`, `enumerationItems`, `enumerationItem`, `enumerationItemLabel` and the type `EnumerationItemsHolder`. They read items in both shapes. Use them instead of `items[key]`.
