# hERP Backup Service

Server-side mediator between backup client containers and herp. Clients never
talk to the herp content API directly: they authenticate against this service,
which uses its own apiKey/secret to read/write the backup collections.

## Endpoints (client-facing)

All on the **public listener** (`server.publicPort`, 7100 by default) — the port the manifest
declares as ingress and an operator publishes. The core-facing port 6100 carries only what herp
talks to (`/install`, `/health`, tasks) and stays inside the app network.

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

The file the core bind-mounts. `app` is the root the SDK reads, and the inner `app`
block is this app's own configuration — the shape `IBackupServiceConfig` describes.

```jsonc
{
  "app": {
    "connection": { "apiKey": "", "apiSecret": "", "host": "http://localhost", "port": 5050, "routePrefix": "/api" },
    "server": { "port": 6100, "publicPort": 7100, "host": "localhost" },
    "app": {
      "enrollmentToken": "change-me-enrollment-token",
      "staleJobMinutes": 15
    }
  }
}
```

For a core-managed container the file is on the docker host, under
`<containerRuntime.appDataPath>/<alias>/configuration/config.json`, and the core mounts
it into the app. It writes `app.connection` there and merges, so the `app.app` block is
the operator's to add — the app starts without it and refuses every enrollment until the
token is set. (The environment is not an alternative here: the SDK lower-cases env keys,
so a camelCase setting like `enrollmentToken` can only be set in the file.)

`apiKey`/`apiSecret` are filled automatically on install. A background loop marks
jobs with no heartbeat in `staleJobMinutes` as `incomplete`.

Port `6100` is the default and the one a core-managed container is addressed under;
a locally run app may pick anything else via `app.server.port`. The client API listens
on `app.server.publicPort` (7100) — nothing reaches it until an operator publishes it
under **Ports** on the app's page.

## Develop

```
pnpm --filter herp-app-backup dev
```

## Image

Built from the repository root — the app depends on the `herp-app` / `herp-connect` /
`herp-types` workspace packages, so the workspace is the build context:

```
docker build -f apps/herp-apps/backup/server/Dockerfile -t registry.his/herp/backup:dev .
```

The image's `WORKDIR` is `/repo/apps/herp-apps/backup/server`: that is where the core
reads `manifest.yml` and the folders it names out of the image, and where it mounts
`configuration/`.
