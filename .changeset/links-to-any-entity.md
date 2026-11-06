---
"api": minor
"web": minor
---

admin: 🔗 A link field can point to records of any entity: a "Reference multiple" field that lists no entities takes a record of any entity, and a list of them links one record to many records of different entities (the add-field dialog offers "Link to a record" and "Links to records", the field editor narrows the entities under "Linkable entities" — emptied again, any entity). Such links now work everywhere a reference does: filters, timelines (a source can list the records linking the shown one through such a list), "Used in", the delete guard and the search reindex; `index: true` indexes them, also on a list. They show the linked record's label with its entity, and the picker searches records of all entities by name. A link to an entity that no longer exists reads as its hid instead of failing the whole page, and narrowing the entities later keeps the records that link others readable.
dev: 🧩 Field definition updates replace arrays (`references`, `units`, `allowedTerms` …) instead of merging them index by index, so a list can shrink or be cleared. `useContentById` merges a caller's `meta` with its context header.
