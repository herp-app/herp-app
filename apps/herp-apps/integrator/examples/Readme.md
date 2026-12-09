# Example configurations

These files are **not loaded at runtime**. They illustrate every pattern the
sync engine supports so you can copy the closest match into your own
`configuration/` directory and adjust the column / entity names.

## File overview

| File | Direction | Highlights |
|---|---|---|
| [`addresses.yml`](addresses.yml) | toHerp + fromHerp | Minimal mapping, low syncOrder so dependants resolve. fromHerp with `resolve` for a ZIP code lookup. |
| [`products.yml`](products.yml) | toHerp + fromHerp | `defaultData`, `addStrings`, `resolve` (both directions), `toDataType`. |
| [`customers.yml`](customers.yml) | toHerp + fromHerp | Phone string assembly via three chained `addStrings`. `fallbackColumns`. `resolveMultiple` for a 1:n address list. |
| [`orders.yml`](orders.yml) | toHerp | WHERE-clause-scoped source query. Many `resolve` transformers with `mandatory: true`. |
| [`orders.status.yml`](orders.status.yml) | toHerp | Splitting one hERP entity across multiple yml files. `customFunction` deriving a status from joined helper columns. |
| [`measure.yml`](measure.yml) | toHerp + fromHerp | `measure` transformer: scalar column + unit mapping ⇄ hERP measure value `{amount, unit}` (fixed `unit` or `unitColumn`/`unitMap`, extra unit column on the way back). |
| [`price-tiers.yml`](price-tiers.yml) | toHerp | Child-table aggregation: tier rows grouped via `aggregate` into the parent product's `priceTable.tiers` array (`keys.herpField`, a nested path), with `aggregate.parentValues` setting `priceTable.origin`, sorted by `MIN_QTY`, re-aggregated on child changes. |
| [`report-demo.yml`](report-demo.yml) | toHerp | Run-report CSV: `resolveFallback` / `mandatoryMiss` rows plus custom rows added by a `valueFnc` (see `auditCountry` in `sync.cjs`); also the dry-run entry point. |
| [`csv-import.yml`](csv-import.yml) | toHerp | Read-only ingestion from a remote CSV feed. |
| [`csv-export.yml`](csv-export.yml) | fromHerp | hERP → local CSV file as a data-export target. |
| [`sync.cjs`](sync.cjs) | – | Custom value functions referenced from the yml files via `valueFnc:`. |
| [`config.example.json`](config.example.json) | – | Service config with Firebird, local CSV and remote CSV adapters wired up. |

## Adopting an example

1. Copy the yml file(s) you need into `configuration/`.
2. Rename `serviceName` to match an entry in your `configuration/config.json`'s
   `services[]` array.
3. Replace placeholder hERP IDs of the form
   `Content__masterdata__<entity>.<defaultHid>` with real document `_hid`s
   from your tenant (the fallback used when no match is found).
4. Adjust column names to your real schema.
5. Drop in (or extend) `configuration/sync.cjs` with any `valueFnc` you
   reference.

The service validates every yml at boot and reports the offending file +
field path on error, so iterate until the warnings disappear.

## Run reports & dry runs

Every run (`syncAll`, `syncByTable`) collects unresolved events — `resolve` /
`resolveMultiple` fallback hits, mandatory-miss skips, unmappable `measure`
units, aggregation parent misses, records deleted by `deleteMissing` — plus any rows custom `valueFnc` code adds
via its third argument (the pre-scoped report sink). At run end the engine
writes one `configuration/reports/<syncName>-<runId>.csv` per table that has
rows; path and row count appear in the table's status / task output.

All sync entry points (`syncAll`, `syncByTable`, `syncItemToHerp`,
`syncItemToTable`) accept an options object with `{ dryRun: true }`: full
mapping, validation and report collection, but **no** herp writes, **no**
table writes and **no** hash-table updates. The status carries the would-be
`creates` / `updates` / `skips` / `conflicts` counts — use it to preview a
new yml against live data before letting it write.

## Cross-references

* See [`../Readme.md`](../Readme.md) for the full sync-engine documentation
  (architecture, transformer reference, hash-table semantics, conflict policy).
* The validator that runs on each yml lives at
  `src/validation/validateSyncTable.ts`.
* End-to-end test that exercises the full pipeline without a real DB:
  [`src/sync/Sync.spec.ts`](../src/sync/Sync.spec.ts).
