---
"api": patch
"herp-connect": patch
"herp-app-integrator": patch
---

🕓 An import that writes side data onto a record, such as price tiers or texts on an article, no longer makes the import user the last editor. The record keeps the editor and save time it had.
🕓 New `?keepAuditFields=true` on `PUT /api/content/:bundle/:entity/:id`: the update leaves `updatedBy` and `updatedAt` as they are. A value the request sends itself still wins. It needs the permission `Special__content__createdFields` with `update`, otherwise the answer is 403 and nothing is written.
🕓 herp-connect: `updateRaw` and `update` take `keepAuditFields` in their options. It is sent as `?keepAuditFields=true` in the signed request target, after the other flags.
🕓 Integrator: new `keepAuditFields: true` under `sync.toHerp` for a table that writes side data onto records another table owns. Every update of the table, rows and aggregated groups, sends the flag. Creates are stamped as before. A run without workflows keeps the flag next to its own. validateSyncTable checks that it is a boolean. The integrator already holds the permission.
