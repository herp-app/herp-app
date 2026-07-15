# hERP Backup Service

Server-side mediator between backup client containers and herp. Clients never
talk to the herp content API directly: they authenticate against this service,
which uses its own apiKey/secret to read/write the backup collections.

## Endpoints (client-facing)

All under the configured `server.routePrefix` (default none).

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| `POST` | `/backup/clients/enroll` | `x-enroll-token` | Zero-config bootstrap; returns `{ clientId, identifier }` |
| `GET`  | `/backup/clients/me/backups` | `x-client-id` | Resolved backup definitions (storage populated) |
| `GET`  | `/backup/clients/me/commands` | `x-client-id` | Drains pending run-now/cancel commands |
| `POST` | `/backup/jobs` | `x-client-id` | Create a job (→ running) |
| `POST` | `/backup/jobs/:id/logs` | `x-client-id` | Append a log chunk (append-only) |
| `POST` | `/backup/jobs/:id/heartbeat` | `x-client-id` | Liveness + progress |
| `PATCH`| `/backup/jobs/:id` | `x-client-id` | Finalise (completed/failed/incomplete) |

Framework also exposes `/health`, `/install`, and the `restart` / `clear-cache` tasks.

## Auth model

- **Enrollment**: client presents the shared `enrollmentToken` (config) once; the
  service issues a stable per-client `identifier` the client persists.
- **Per-request**: client sends `x-client-id: <identifier>`; the service resolves
  the `backupClient` record and touches `lastSeenAt` / `status`.

## Config (`configuration/config.json`)

```jsonc
{
  "service": {
    "connection": { "apiKey": "", "apiSecret": "", "host": "http://localhost", "port": 5050, "routePrefix": "/api" },
    "server": { "port": 6103, "host": "localhost" },
    "service": {
      "enrollmentToken": "change-me-enrollment-token",
      "staleJobMinutes": 15
    }
  }
}
```

`apiKey`/`apiSecret` are filled automatically on install. A background loop marks
jobs with no heartbeat in `staleJobMinutes` as `incomplete`.

## Develop

```
pnpm --filter herp-service-backup dev
```
