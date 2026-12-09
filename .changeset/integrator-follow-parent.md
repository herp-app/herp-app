---
"herp-app-integrator": minor
---

user: ✨ A record whose child rows are written before the record itself becomes visible to its sync now arrives complete in the live sync. Its children come right after it.
dev: ✨ New `aggregate.followParent` (the name of a row table) in a sync table: after a single row of that table synced (change event, dead letter replay), the aggregate collects the group of that row's `keys.column` value, after the parent and in syncOrder. Sync wires the followers at boot and logs a name that is no row table syncing to herp. validateSyncTable checks that it is a name.
