---
"herp-app-integrator": minor
---

user: ✨ A sync that collects child rows into one field of a record (for example price tiers into the price table of an article) can now also set fixed values on the record, for example where the prices come from.
dev: ✨ New `aggregate.parentValues` (field path → value) in a sync table: the values are written to the parent together with the aggregation in `keys.herpField`. `keys.herpField` can be a nested path (`priceTable.tiers`); the rest of the parent document stays. validateSyncTable checks that `parentValues` is an object.
