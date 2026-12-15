---
"herp-app-integrator": minor
---

✏️ A sync table can be `updateOnly`: it updates records another table creates (the status of an order) and skips a row whose record does not exist yet, without an error.
🔁 `retryLive` tries a live change again after the given delays when its row missed a mandatory field, for example an order position that came before its new order.
🗑️ `deleteMissing` can take a `present` query listing every row the source still has, so a table that syncs a window deletes only the records whose row is really gone.
