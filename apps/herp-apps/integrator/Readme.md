<img src="https://herp.app/herp-logo.svg" width="200">

# hERP Integrator

An app that synchronises data between hERP and external systems
(Firebird, CSV files, …) using declarative YAML mappings.

The service runs alongside hERP, holds connections to external databases and
exposes two operator tasks in the hERP UI (`Sync everything`, `Clear Sync
Cache`). Beyond that everything is driven by the YAML files in `configuration/`.

Looking for a starting point? See [`examples/`](examples/Readme.md) for ready-made
yml files covering every supported transformer, the Firebird + CSV adapters
and both sync directions.

---

## How the sync engine works

```
                ┌───────────────────────────┐
                │       Sync (Orchestrator) │
                │                           │
   YAML files →─┼─► loads & validates       │
                │     ISyncTable definitions│
                │                           │
                │  for each definition →    │  ┌────────────────────┐
                │     AdapterTable instance ├─►│  AdapterTable      │
                └───────────────────────────┘  │  (one per yml file)│
                                               │                    │
                              ┌──────────────-─┤  algorithm:        │
                              │                │   • bulk toHerp    │
                              ▼                │   • bulk fromHerp  │
                  ┌─────────────────────┐      │   • single push    │
                  │      Adapter        │      │   • change feed    │
                  │  (firebird, csv,    │      └──┬─────────────────┘
                  │   inMemory, …)      │         │
                  │                     │         │
                  │ count / pageAll /   │         │
                  │ getById / lookup /  │         │
                  │ exists / insert /   │         ▼
                  │ update / onChange   │   ┌──────────────────────┐
                  └─────────────────────┘   │     HerpClient       │
                                            │  (wraps herp-app   │
                                            │   connector or       │
                                            │   InMemoryHerpClient │
                                            │   for tests)         │
                                            └──────────────────────┘

                  ┌───────────────────────────┐
                  │       HashTable           │  ← SQLite/MySQL/Postgres
                  │                           │
                  │ syncId  →  herp-hash      │  change-detection per row
                  │            source-hash    │  + conflict baselines
                  │            (and baselines)│
                  └───────────────────────────┘
```

Each YAML file describes **one logical sync**: a mapping between one external
table and one hERP entity. The `Sync` orchestrator loads all of them at boot,
builds an `AdapterTable` per mapping, opens connections to the configured
adapters and is then ready to run syncs.

---

## Sync directions

Two directions are supported. A single mapping file can opt into either or both.

| Block | Direction | Used by |
|---|---|---|
| `sync.toHerp` | external DB → hERP | bulk sync, push CDC |
| `sync.fromHerp` | hERP → external DB | manual push, CDC subscription |

The sync engine refuses to construct an `AdapterTable` with a `fromHerp` block
when the adapter is read-only (e.g. remote CSV) — misconfigurations fail
**at boot**, not at runtime.

### toHerp (pull / push)

`AdapterTable.syncAllToHerpStart()` walks the source table in pages, maps each
row through the configured transformers, and upserts the resulting document
into hERP.

`AdapterTable.syncItemToHerp(id)` does the same for a single row — this is what
adapters with a change feed (Firebird, polled CSV) invoke when the source
signals an update.

The upsert is **merge-based**: existing hERP values not present in the mapping
are preserved. `defaultData` is only applied on initial creation.

### fromHerp (push / poll)

`Sync.pushFromHerp(entity, values)` is the entry point for pushing hERP-side
changes into the external system. Call it from a hERP subscription handler.

`AdapterTable.syncItemToTable(values)` checks whether a row with the mapped
key already exists in the source; if so it issues an `update`, otherwise an
`insert`. Both go through the adapter — no SQL string-replacement, all values
are bound as parameters.

---

## Adapters

Adapters are the only place that talks to a concrete database. Every adapter
declares its `capabilities` (`read` / `write` / `changeFeed`) so the engine
can refuse incompatible configurations.

### FirebirdAdapter

Read + write + change feed.

* On `install()` creates the `HERPSYNC` change-detection table and generator if
  they don't exist (idempotent).
* Per-table trigger `<TABLE>_SYNC` is installed via `installTrigger(table)`;
  table name is validated against `^[A-Z0-9_]+$` to prevent injection.
* `init()` starts a polling loop (default 3 s, configurable) that
  atomically `DELETE`s claimed rows from `HERPSYNC` so they are never
  processed twice, even on restarts.
* All queries use parameter binding; placeholders like `%id%` in YAML are
  rewritten to `?` and bound.

### CsvAdapter

Read + write (local) **or** read-only (remote).

* `location` can be a directory or a single `.csv` file. For a directory the
  file used per table is `${location}/${TABLE}.csv`.
* Local paths → `capabilities.write = true`. The adapter writes atomically
  via `writeFile(.tmp)` + `rename`. Use this to turn a YAML mapping into a
  herp-side **data export**.
* `http://` / `https://` URLs → `capabilities.write = false`. Setting
  `fromHerp` against a remote CSV is rejected at boot.
* Optional `pollIntervalMs` re-fetches the remote file and emits `onChange`
  events per row when the file's signature changes — gives remote CSVs a
  pseudo-CDC.
* The CSV parser supports quoted fields with escaped quotes; the writer
  preserves the original header column order and quotes any value that
  contains the delimiter / a quote / a newline.

### InMemoryAdapter

A test-only adapter that satisfies the full Adapter surface. Used by every
spec in this repo and available for integration tests in dependent code.

* `seed(table, rows)` / `rows(table)` / `emit(table, id)` are the test helpers.
* `lookupImpl` is a pluggable function so tests can simulate any
  `WHERE …` predicate.

### Adding a new adapter

1. Create a class extending `Adapter` (`src/adapter/<Name>Adapter.ts`).
2. Implement `count`, `pageAll`, `getById`, `lookup`; for writable adapters
   also `exists`, `insert`, `update`; for push CDC also `onChange`.
3. Declare the adapter type in `IService` (`src/interfaces/interfaces.ts`) and
   wire it into `adapterFactory`.

You do **not** touch `AdapterTable` or the sync algorithm — those are
adapter-agnostic.

---

## YAML configuration

One file per sync. Filename is cosmetic; the `name` field identifies the sync.

```yaml
name: products                 # unique within the service
serviceName: extDb             # must match an entry in config.json services[]
table: V_PRODUCTS              # name of the external table (lookups, triggers)
entity: masterdata__products   # bundle__entity in hERP
syncOrder: 10                  # syncs run in ascending syncOrder
sync:
  toHerp: { … }                # external → hERP
  fromHerp: { … }              # hERP → external (optional)
```

### `sync.toHerp`

```yaml
sync:
  toHerp:
    sources:
      main:
        all:   SELECT FIRST %limit% SKIP %skip% ID, PRODUCT_LABEL, PRICE FROM V_PRODUCTS
        count: SELECT COUNT(*) FROM V_PRODUCTS
        id:    SELECT ID, PRODUCT_LABEL, PRICE FROM V_PRODUCTS WHERE id = %id%
    keys:
      column: ID                # source column that uniquely identifies a row
      herp:   externalId        # herp field that mirrors that key
    defaultData:                # applied on CREATE only, not on UPDATE
      currency: EUR
    mapping:
      - herp: externalId
        column: ID
        mandatory: true
      - herp: title
        column: PRODUCT_LABEL
        mandatory: true
      - herp: price
        column: PRICE
```

| field | required | meaning |
|---|---|---|
| `sources.main.all` | yes | paged read; receives `%limit%` / `%skip%` |
| `sources.main.count` | yes | total row count for progress reporting |
| `sources.main.id` | yes | single-row read; receives `%id%` |
| `keys.column` | yes | source column holding the stable id |
| `keys.herp` | yes | hERP field that mirrors `keys.column` |
| `defaultData` | no | extra fields applied **only on create** |
| `mapping[].herp` | yes | hERP field path (dot notation supported via lodash) |
| `mapping[].column` | yes | source column to read |
| `mapping[].fallbackColumns` | no | tried in order if `column` is empty |
| `mapping[].mandatory` | no | row is skipped if this field ends up missing |
| `mapping[].transform` | no | array of transformers, see below |
| `deleteMissing` | no | `true`: after a complete run, delete the herp records whose source row is gone (see below) |
| `sources.main.present` | no | with `deleteMissing`: every row still in the source, so a window in `all` deletes nothing outside it (see below) |
| `updateOnly` | no | `true`: only update records another table creates, skip a row without one (see below) |
| `retryLive` | no | delays in seconds: a live change that missed a mandatory field is tried again (see below) |

#### Removing records whose row is gone (`deleteMissing`)

```yaml
sync:
  toHerp:
    keys:
      column: ID
      herp: averpId
    deleteMissing: true
    mapping:
      - herp: averpId          # deleteMissing reads each row's key from this entry
        column: ID
        mandatory: true
```

After a complete bulk run of the table, the engine deletes every active record of the entity
that carries the sync key (`keys.herp`) but whose key no source row of the run kept.

- Every row read keeps its key, whatever happened to it: written, unchanged (hash
  short-circuit), skipped by `skip.filter`, in conflict or in error. Its source row is there.
- A row that the hooks drop with `skip: true` keeps nothing, so its record is deleted. A row
  that a hook moves to another table leaves the old record behind this way.
- A hook that returns `{ skip: true, keep: true }` drops the row but keeps its record. That is
  for a transient miss, for example when a referenced variant or customer is not in herp yet.
- Records without the key (made by hand in herp) and records matching `skip.filter` always stay.
- Only a real bulk run deletes. A dry run, a probe (`skipHashShortcut`), a single-row (CDC) sync
  and a run that ends with an error delete nothing.
- A run that read no source row deletes nothing. So does a run in which a row has no readable key.
  Both say why in the run report (kind `deleteMissingSkipped`).
- The deletes go through the run's writer, so "Sync everything without workflows" deletes without
  workflows too. Each deletion is a run-report row (kind `deleteMissing`, the record's hid as
  value) and counts in the table status as `deletes`. herp deletes softly (`deleted: true`).

Rules for the configuration:

- Row tables only: `validateSyncTable` refuses it on `aggregate` and `createOnly` tables and
  anywhere outside `sync.toHerp`.
- A mapping entry must write `keys.herp`. An unchanged row never runs the full mapping, so the
  engine reads its key from that entry. A key that only a hook sets is not enough.
- The table must be the only source of records with this key in the entity. Records another
  table writes with the same key field would count as missing.
- The source should hold still during the run, like the AvERP copy of the night sync. The run
  reads it page by page, and on a source that changes meanwhile a row can slip between two
  pages. Its record would then be deleted.

A table whose `all` reads a window (orders saved since a date) names every row the source still
has in `sources.main.present`. The engine reads it in one go after the run (no paging, no
`%limit%`), and the rows it lists keep their records too. So only a record whose row is really
gone is deleted, not every record outside the window:

```yaml
sync:
  toHerp:
    deleteMissing: true
    sources:
      main:
        all: SELECT FIRST %limit% SKIP %skip% ... WHERE AUFTRAG = 'J' AND GESPEICHERT > '2025-01-01'
        present: SELECT ID FROM BAUF WHERE AUFTRAG = 'J'
```

- It needs the columns the `keys.herp` mapping entries read.
- A row the hooks dropped in the run (`skip: true` without `keep`) stays missing, even when the
  present query lists it.
- A present query that lists no row, or a row without a readable key, deletes nothing and says
  why in the run report (kind `deleteMissingSkipped`).

#### Side data on records another table creates (`updateOnly`)

```yaml
sync:
  toHerp:
    updateOnly: true
```

The table only updates records. A row whose record does not exist yet (the status of an order
the orders table has not brought in yet) is skipped: no create, no row error and no hash
baseline, so it syncs with its next change or the next run once the record is there. A bulk run
counts it as `missingSkips` and writes a run-report row (kind `recordMissing`). `defaultData`
has no use here, as it applies on create only. `validateSyncTable` refuses it together with
`createOnly`, `deleteMissing` and `aggregate`.

#### Trying a live change again (`retryLive`)

```yaml
sync:
  toHerp:
    retryLive: [30, 120]
```

A change event whose row missed a mandatory field is synced again after 30 s, and if it misses
again after another 120 s. After the last try the error stays in the log as before. This is for a
row that links a record another table brings in live at the same moment: an order position
arrives in the same poll as its new order and can run first, so its order resolve finds
nothing. Other errors (herp rejects the write) are not tried again, and bulk runs never are.

#### Children that follow their parent (`aggregate.followParent`)

An aggregate table collects child rows into a field of a parent record (see
[`examples/price-tiers.yml`](examples/price-tiers.yml)). On a live source, each child row's change
event re-collects its group. That fails when the children change before the parent becomes visible
to the parent's `id` query, for example when that query only takes records that are released:
their events find nothing, and the release changes only the parent.

```yaml
# orderPositions.yml
sync:
  toHerp:
    aggregate:
      groupBy: ORDER_ID
      followParent: orders   # the name of the parent's table
```

After a single row of the named table synced (its change event, a dead letter replay), every table
that follows it collects the group whose key is that row's `keys.column` value. The followers run
one after the other in their `syncOrder`, after the parent was written, so none misses it.
An empty group clears the field. Bulk runs are unchanged. `followParent` must name a row table
that syncs to herp. Boot logs a name that misses, and the table then does not follow.

### `sync.fromHerp`

```yaml
sync:
  fromHerp:
    destination:
      update: UPDATE PRODUCTS SET %fields% WHERE EXTERNAL_KEY LIKE '%id%'
      insert: INSERT INTO PRODUCTS (%fields%) values (%fieldValues%)
      exists: SELECT ID FROM V_PRODUCTS WHERE EXTERNAL_KEY LIKE '%id%'
    sources:
      main:
        entity: masterdata__products
    keys:
      herp:   externalId
      column: EXTERNAL_KEY
    defaultData:
      ACTIVE_FLAG: "Y"
    mapping:
      - herp: title
        column: PRODUCT_LABEL
        mandatory: true
      - herp: price
        column: PRICE
        # mapping[].sqlCommand: literal SQL fragment used in place of `?`
        # e.g. for NOW() / sequence next-values / db-side calculations
```

Placeholders the engine fills in for you:
* `%fields%` → `col1=?, col2=?, …` for UPDATE; `col1, col2, …` for INSERT.
* `%fieldValues%` → `?, ?, …` for INSERT.
* `%id%` → the value of `keys.herp` for this row, bound as a parameter.

`mapping[].sqlCommand` lets you inject a fragment instead of a `?` for an
UPDATE — useful for `NOW()`, `gen_id(...)`, sequence next-values etc.

---

## Transformers

Transformers post-process each mapped value. They live under
`mapping[].transform[]` and run in declaration order. Each one declares a
`direction` (`toHerp`, `toTable`, `both`) telling the engine whether to apply
it on the way out, the way back, or both.

### `addStrings`

Concatenate a prefix / suffix around the value, optionally combining with the
previously assembled value at the same `herp:` path. Use this to build phone
strings out of several columns, etc.

```yaml
- herp: phone
  column: PHONE_PREFIX
  transform:
    - type: addStrings
      direction: toHerp
      suffix: "/"
- herp: phone
  column: PHONE_LOCAL
  transform:
    - type: addStrings
      direction: toHerp
- herp: phone
  column: PHONE_EXTENSION
  transform:
    - type: addStrings
      direction: toHerp
      prefix: " - "
```

| field | meaning |
|---|---|
| `prefix` / `suffix` | wrap the current value |
| `mode: append` (default) / `prepend` | whether to add **after** or **before** any previously-built value at the same path |

### `toDataType`

Cast the value to a JS type.

```yaml
transform:
  - type: toDataType
    direction: both
    dataType: number      # or: string | date | boolean
```

* Numbers that fail to parse become `undefined` (instead of `NaN`).
* `boolean` accepts `true`, `1`, `yes`, `y` (case-insensitive).
* `date` for a missing value with `mandatory: true` returns `new Date()`.

### `resolve` — reference lookup (single)

Resolve a foreign-key column to a hERP `_hid`, or the other way around.

```yaml
- herp: tax
  column: TAX_RATE
  transform:
    - type: resolve
      direction: both
      toHerp:
        entity: masterdata__taxes        # bundle__entity
        fieldName: value                 # field to compare against
        fallBackValue: Content__masterdata__taxes.<defaultHid>
        valueFnc: taxToHerp              # optional value-fn (see "Custom functions")
      toTable:
        lookupQuery: "SELECT ID FROM V_TAXES WHERE PERCENT = %value%"
        columnName: ID                   # which column in the result to use
        herpField: value                 # field on the hERP referent to read first
        fallBackValue: 0
        valueFnc: taxToExternal
```

* **toHerp**: looks up `${entity}` by `${fieldName} = ${value}` and writes the
  `_hid` of the first match. Falls back to `fallBackValue` if none.
* **toTable**: if the input is a hERP `_hid` the referenced document is fetched
  and `herpField` is read off it. Then a parameterised query against the source
  is executed; the value at `columnName` of the first row is returned.

`direction: both` is allowed with only one of `toHerp` / `toTable` defined —
useful for one-way mappings on a field that is only ever synced in one
direction.

### `resolveMultiple` — reference lookup (multi)

For 1:n relations. Fetches multiple linked source rows and resolves each one
to a hERP `_hid`. The resulting array is written to the hERP field.

```yaml
- herp: addresses
  column: ID
  transform:
    - type: resolveMultiple
      direction: both
      toHerp:
        entity: masterdata__addresses
        fieldName: externalId
        query: SELECT ADDRESS_ID FROM V_CUSTOMER_ADDRESSES WHERE CUSTOMER_ID = %columnName%
        columnName: ADDRESS_ID
        valueFnc: prefixWithSource       # optional
```

* `query` is executed against the source with `%columnName%` bound to the
  current `column` value.
* The `columnName` field is the column in each returned row that holds the
  foreign id to look up in hERP.

### `customFunction` — arbitrary JS

Run a user-supplied function from `configuration/sync.cjs`.

```yaml
- herp: status
  column: ID
  transform:
    - type: customFunction
      direction: both
      toHerp:
        fallBackValue: created
        valueFnc: orderStatusMapping     # (value, row) => "done" | "in-production" | …
```

Each side receives `(value, row)` where `value` is the current piped value and
`row` is the full source row (toHerp) / the full hERP values (toTable). The
function may return any value. If it returns `undefined` / `null` / `""`, the
configured `fallBackValue` is used.

### Direction semantics summary

| direction | toHerp pass runs | toTable pass runs |
|---|---|---|
| `toHerp` | ✓ | ✗ |
| `toTable` | ✗ | ✓ |
| `both` | ✓ | ✓ |

A transformer also needs the relevant `toHerp` / `toTable` config block to
actually do anything in that direction. If `direction: both` but only one side
is configured, the other direction is effectively a no-op.

---

## Custom value functions (`configuration/sync.cjs`)

`sync.cjs` exposes named functions referenced via `valueFnc:` in transformers.
A single resolver loads it once; unknown function names produce a single
warning and leave the value unchanged.

```js
// configuration/sync.cjs
module.exports = {
    // Convert a percentage stored as "19" to a 1.19 multiplier
    taxToHerp:     (value) => 1 + Number(value) / 100,
    // …and back
    taxToExternal: (value) => Math.round((value - 1) * 100),

    // Lowercase external usernames, with one explicit rename
    usernameToHerp: (value) => {
        if (!value) return value;
        if (value === "LEGACY_USER") return "modern.user";
        return String(value).toLowerCase();
    },

    // Derive a herp status from several boolean-ish columns
    orderStatusMapping: (_value, row) => {
        if (row?.HAS_INVOICE)       return "done";
        if (row?.HAS_DELIVERY_NOTE) return "in-delivery";
        if (row?.IN_PRODUCTION)     return "in-production";
        return "created";
    },
};
```

Each function is called as `fn(value, secondArg)` where `secondArg` depends on
the calling transformer:
- `resolve`: not used.
- `resolveMultiple`: parent row's `column` value.
- `customFunction`: the full row / values object.

---

## Hash table & conflict detection

Every sync row is fingerprinted in the SQL hashtable database. The schema per
SyncTable is:

| column | meaning |
|---|---|
| `syncId` | the row's source-side primary key (`keys.column` value) |
| `table` | md5 of the last source row seen, stable serialisation |
| `herp` | md5 of the last hERP values seen, excluding `updatedAt` / `updatedBy` |
| `tableBase` | source-side baseline at the last completed sync |
| `herpBase` | hERP-side baseline at the last completed sync |

Hashing is **deterministic** — keys are sorted, dates ISO-encoded, ignored
fields stripped — so two equivalent rows never produce different digests.

On every iteration the engine inspects the current row against the stored
hashes and decides:
- **no change** → skip the write entirely.
- **one-sided change** → propagate it, update the baselines.
- **both sides changed** since the last successful sync → conflict.

The conflict policy is configurable per AdapterTable (`onConflict`). The
default is `skip`: log a warning, increment a counter (`status.conflicts`),
and leave both sides untouched. `preferHerp` / `preferSource` resolve the
conflict the corresponding way (room is reserved in the API; preferred-side
overwrite is straightforward but unused by default).

`clearCache` blanks all four hash columns so the next run resyncs every row
from scratch — useful after a YAML change that affected the mapping.

---

## Tasks

The service exposes two tasks in the hERP UI:

### `Sync everything` (`/sync/all`)

Calls `Sync.syncAll()` which runs every loaded SyncTable sequentially in
`syncOrder` order, awaiting each. Progress is exposed via the task's
`onStatus` handler and returns a per-table status array:

```ts
interface ISyncTableStatus {
    name: string;
    numberOfElements: number;
    processedElements: number;
    donePercentage: number;
    status: "idle" | "busy" | "done" | "error";
    error?: string;
    syncStart?: Date;
    syncEnd?: Date;
    duration?: number;
    conflicts?: number;
}
```

### `Clear Sync Cache` (`/clearHashTable`)

Calls `Sync.clearCache()`. Use it after a mapping change or when migrating to
a different conflict-detection model.

---

## `config.json`

```json
{
  "service": {
    "connection": {
      "apiKey":      "<herp-api-key>",
      "apiSecret":   "<herp-api-secret>",
      "host":        "http://localhost",
      "port":        5050,
      "routePrefix": "/api"
    },
    "server": { "port": 6100, "host": "localhost" },
    "service": {
      "services": [
        {
          "name":     "extDb",
          "adapter":  "firebird",
          "host":     "db.example.local",
          "port":     3050,
          "database": "/path/to/database.gdb",
          "user":     "<db-user>",
          "password": "<db-password>"
        },
        {
          "name":      "exportCsv",
          "adapter":   "csv",
          "location":  "/var/herp/exports",
          "delimiter": ",",
          "header":    true
        },
        {
          "name":           "remoteFeed",
          "adapter":        "csv",
          "location":       "https://feeds.example.com/daily/",
          "pollIntervalMs": 60000
        }
      ],
      "hashTable": {
        "dialect": "sqlite",
        "storage": "configuration/hashes.sqlite"
      }
    }
  }
}
```

`hashTable` follows the Sequelize options shape — `dialect: "mysql" | "postgres"
| "sqlite" | …` plus the matching `host` / `port` / `username` / `password` or
`storage`. Logging is suppressed by default; pass `logging: console.log` to
re-enable.

Do not commit real credentials to version control. Inject them via environment
variables or a deployment-time secret manager and reference them from a
local-only `config.<NODE_ENV>.json` (the service resolves
`config.${NODE_ENV}.json` when `NODE_ENV` is set).

---

## Development

```sh
pnpm install                # at the repo root
cd apps/herp-apps/integrator
npm run dev                 # tsx watch
npm test                    # jest, no external services required
npm run typecheck           # tsc --noEmit
npm run build               # tsc → build/
```

### Testing without hERP / a real DB

All tests use:
* `InMemoryHerpClient` instead of a real hERP connector.
* `InMemoryAdapter` / `CsvAdapter` against temp files instead of Firebird.
* `HashTable` against an in-memory SQLite (`:memory:`).

See `src/sync/Sync.spec.ts` for an end-to-end example that wires three CSV-
and memory-backed adapters together and exercises a full sync.

### Docker

```sh
docker build . --platform linux/amd64 \
    -t <registry>/herp/integrator:latest
docker save <registry>/herp/integrator:latest \
    | ssh -C <deploy-user>@<deploy-host> docker load
```
