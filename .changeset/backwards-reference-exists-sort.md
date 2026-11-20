---
"api": minor
"web": minor
"herp-types": minor
---
admin: 🔗 A filter on a backwards reference list can ask "has a referencing record" or "has none" (`$exists`). Before, such a filter never matched. Filter forms offer it next to "is one of".
admin: 🗑️ Deleted records no longer show up in a backwards reference list, and filters and counts no longer see them.
admin: ↕️ A backwards reference field can sort its records with `reference.sort`, for example `sequence: 1`. Equal values are ordered by id.
admin: 🐛 A filter on a backwards reference list inside "or" / "and" no longer breaks the query, and the count of such a list matches its entries. Paging with such a filter only cuts the page after the lookup, so no match is lost.
dev: 🧩 herp-types has `filterOperatorKeysForField` and `isBackwardsReferenceList` for the operators a filter offers on a concrete field.
