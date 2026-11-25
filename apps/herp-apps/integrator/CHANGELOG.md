# herp-app-integrator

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
