# herp-app-integrator

## 1.3.1

### Patch Changes

- Updated dependencies [41f6d5f]
- Updated dependencies [50ed67b]
- Updated dependencies [8fe57e2]
- Updated dependencies [49de800]
  - herp-types@0.5.0
  - herp-app@1.4.2

## 1.3.0

### Minor Changes

- bfd6aa2: ✏️ A sync table can be `updateOnly`: it updates records another table creates (the status of an order) and skips a row whose record does not exist yet, without an error.
  🔁 `retryLive` tries a live change again after the given delays when its row missed a mandatory field, for example an order position that came before its new order.
  🗑️ `deleteMissing` can take a `present` query listing every row the source still has, so a table that syncs a window deletes only the records whose row is really gone.

### Patch Changes

- c6a2ba7: 🔁 Live sync: a new AvERP record no longer arrives several times. Creating, saving and printing it leaves several change entries, and each of them created the record in herp when they ran side by side. Now the changes of one record run one after another, and a poll hands each changed row on once.
  🧩 This also holds across tables: two tables that write the same record, like orders (V_BAUF) and the order status (BAUF), wait for each other. A change that comes in while its row syncs brings exactly one more sync with the newest values.
- d701f6e: 🔌 A source with `changeFeed: false` no longer installs triggers, as its documentation always said.

## 1.2.1

### Patch Changes

- ebe0118: 🕓 An import that writes side data onto a record, such as price tiers or texts on an article, no longer makes the import user the last editor. The record keeps the editor and save time it had.
  🕓 New `?keepAuditFields=true` on `PUT /api/content/:bundle/:entity/:id`: the update leaves `updatedBy` and `updatedAt` as they are. A value the request sends itself still wins. It needs the permission `Special__content__createdFields` with `update`, otherwise the answer is 403 and nothing is written.
  🕓 herp-connect: `updateRaw` and `update` take `keepAuditFields` in their options. It is sent as `?keepAuditFields=true` in the signed request target, after the other flags.
  🕓 Integrator: new `keepAuditFields: true` under `sync.toHerp` for a table that writes side data onto records another table owns. Every update of the table, rows and aggregated groups, sends the flag. Creates are stamped as before. A run without workflows keeps the flag next to its own. validateSyncTable checks that it is a boolean. The integrator already holds the permission.
  - herp-app@1.4.1

## 1.2.0

### Minor Changes

- b99867a: ✨ A sync that collects child rows into one field of a record (for example price tiers into the price table of an article) can now also set fixed values on the record, for example where the prices come from.
  ✨ New `aggregate.parentValues` (field path → value) in a sync table: the values are written to the parent together with the aggregation in `keys.herpField`. `keys.herpField` can be a nested path (`priceTable.tiers`); the rest of the parent document stays. validateSyncTable checks that `parentValues` is an object.
- b9940c2: 🧹 A sync table can remove herp records whose source row is gone: `deleteMissing: true` under `sync.toHerp`. After a complete run of the table, every record that carries the table's sync key but has no row in the source any more is deleted. Records without the key, for example ones made by hand in herp, and records protected by `skip.filter` always stay. A dry run, a probe, a single-row sync, a failed run and a run that read no rows delete nothing. Each deletion is listed in the run report and counted in the table status.
  🧹 Integrator: `ISyncTableToHerp.deleteMissing`. A bulk run notes the herp key of every source row it reads (from the mapping entries for `keys.herp`). A row that the hooks drop with `skip: true` keeps nothing, so its record is deleted. A hook that returns `{ skip: true, keep: true }` drops the row but keeps its record (new `ITableHookDeriveResult.keep`, for a transient miss). After the row loop the run pages through the entity's active records and deletes those whose key no row kept, through the run's writer, so a run without workflows deletes without them as well. It deletes nothing when a row has no readable key. New status counter `deletes`, run report kinds `deleteMissing` and `deleteMissingSkipped`. validateSyncTable refuses `deleteMissing` on aggregate and createOnly tables, without a mapping entry for `keys.herp`, and outside `sync.toHerp`.
- b9940c2: ✨ A record whose child rows are written before the record itself becomes visible to its sync now arrives complete in the live sync. Its children come right after it.
  ✨ New `aggregate.followParent` (the name of a row table) in a sync table: after a single row of that table synced (change event, dead letter replay), the aggregate collects the group of that row's `keys.column` value, after the parent and in syncOrder. Sync wires the followers at boot and logs a name that is no row table syncing to herp. validateSyncTable checks that it is a name.
- b9940c2: 🔕 The integrator has a new task "Sync everything without workflows". It is the same run as "Sync everything", but herp starts no workflow for its writes. It is meant for a nightly rebuild whose derived values are rebuilt afterwards on purpose. The integrator asks for the new permission "Write without starting workflows". Update the app in herp to grant it, on a core that knows the permission.
  🔕 herp-connect: `createRaw`, `create`, `updateRaw`, `update`, `deleteRaw` and `delete` take `skipWorkflowTriggering` in their options. It is sent as `?skipWorkflowTriggering=true` in the signed request target, next to `skipVersion` on an update (new type `ContentWriteOptions`).
  🔕 Integrator: `SyncAllOptions` and `SyncRunOptions` take `skipWorkflowTriggering`. During such a bulk run every create and update goes through `withoutWorkflowTriggering(herp)`, the writes of the table hooks included. A connector without `updateRaw` refuses such a write.

### Patch Changes

- Updated dependencies [3a647fd]
- Updated dependencies [a0aa87c]
- Updated dependencies [13489d2]
- Updated dependencies [21a928d]
- Updated dependencies [1a6e4a2]
- Updated dependencies [716faa0]
- Updated dependencies [96e148c]
- Updated dependencies [a681616]
- Updated dependencies [36fde33]
- Updated dependencies [1c7de18]
- Updated dependencies [89c0f20]
  - herp-types@0.4.0
  - herp-app@1.4.0

## 1.1.7

### Patch Changes

- Updated dependencies [9c4d422]
- Updated dependencies [e1e7186]
- Updated dependencies [f38cdaf]
- Updated dependencies [203d5b2]
  - herp-types@0.3.0
  - herp-app@1.3.3

## 1.1.6

### Patch Changes

- Updated dependencies [8c139d1]
- Updated dependencies [1933813]
- Updated dependencies [75a2814]
- Updated dependencies [92f9773]
- Updated dependencies [75a2814]
- Updated dependencies [6759d10]
  - herp-types@0.2.0
  - herp-app@1.3.2

## 1.1.5

### Patch Changes

- Updated dependencies [9395f38]
  - herp-types@0.1.1
  - herp-app@1.3.1

## 1.1.4

### Patch Changes

- Updated dependencies [61e0081]
- Updated dependencies [a5885f0]
- Updated dependencies [a5885f0]
- Updated dependencies [66a8734]
- Updated dependencies [a5885f0]
- Updated dependencies [a5885f0]
- Updated dependencies [a5885f0]
- Updated dependencies [5cee604]
- Updated dependencies [3cbb3ea]
- Updated dependencies [3cbb3ea]
  - herp-types@0.1.0
  - herp-app@1.3.0

## 1.1.3

### Patch Changes

- Updated dependencies
  - herp-app@1.2.0

## 1.1.2

### Patch Changes

- Updated dependencies [3932320]
- Updated dependencies [1eb8903]
- Updated dependencies [eebd112]
  - herp-app@1.1.0
  - herp-types@0.0.2

## 1.1.1

### Patch Changes

- herp-app@1.0.3

## 1.1.0

### Minor Changes

- A probe task per table (`sync-<table>-probe`, `POST /sync/table/<table>-probe`, title "Probelauf <table>"): a dry run that bypasses the hash short-circuit, so every source row runs through mapping and the hooks again, with `probe: true` in the hook params. Nothing is written, no hash baselines change, a second start while a probe runs returns the running status. Internally `skipHashShortcut` is a new option on `SyncRunOptions` / `SyncAllOptions`.

## 1.0.4

### Patch Changes

- `sourceStatus` hands on a Firebird database's creation time as the zone-less local time of the database server (Firebird stores no zone); 1.0.3 labelled it UTC, which put a copy two hours into the future.

## 1.0.3

### Patch Changes

- A `sourceStatus` task (`GET /sources/status`) reports every configured source: reachable or not, and for Firebird the database file and its creation time, which is the restore time of a copy — the nightly reads it to tell a stale copy from a fresh one.

## 1.0.2

### Patch Changes

- A Firebird query times out instead of hanging, and a timeout or socket error rebuilds the connection pool and retries the query, so a run survives a connection the peer dropped while the machine slept (`queryTimeoutMs`, `poolSize` per service).
- A missing `hashTable` block falls back to `hashes.sqlite` next to the configuration and missing `services` no longer crash the boot; the image builds the sqlite3 binding it needs.

## 1.0.1

### Patch Changes

- Updated dependencies [739b579]
  - herp-app@1.0.2
