---
"api": minor
---

admin: 🔗 New workflow node "Find references": it finds the records of one entity a text refers to — by a value that equals a field (e.g. the sender address), by what a pattern finds in the text (e.g. an inquiry number, written as stored with a format like `A-$1`), or by full text (e.g. the sender's name, every word must match). Each rule has a weight, rules that hit the same record add up, and the node says `found` (exactly one record reaches the threshold, with its hid), `ambiguous` or `none` — an If node on the status decides what to write. A rule on a field the entity does not have fails when the workflow is saved, naming the fields there are.
dev: 🔍 `ContentResolver.search` takes `searchOn` (match the text only in these fields; fields the viewer cannot read are left out), `matchAllWords`, `minScore` and `withScore` (hits carry `_score`, 0–1); an exact identifier field also matches its compact form. The search without a search server (tests) now finds free text in every field, word by word. `FilterSchema.isKnownPath` tells whether a filter would keep a condition on a path.
