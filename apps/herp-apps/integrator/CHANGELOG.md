# herp-app-integrator

## 1.0.2

### Patch Changes

- A Firebird query times out instead of hanging, and a timeout or socket error rebuilds the connection pool and retries the query, so a run survives a connection the peer dropped while the machine slept (`queryTimeoutMs`, `poolSize` per service).
- A missing `hashTable` block falls back to `hashes.sqlite` next to the configuration and missing `services` no longer crash the boot; the image builds the sqlite3 binding it needs.

## 1.0.1

### Patch Changes

- Updated dependencies [739b579]
  - herp-app@1.0.2
