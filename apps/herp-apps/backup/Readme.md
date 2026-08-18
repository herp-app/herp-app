# hERP Backup System

End-to-end backup management for herp-managed machines: scheduled database and
file backups to swappable SMB / S3 storage, with live job status, progress and
client health surfaced in herp.

## Architecture

```
┌──────────────────┐   1 token, service endpoints   ┌──────────────────┐   apiKey/secret   ┌──────────────┐
│  Client container │ ─────────────────────────────▶ │ herp-app-        │ ────────────────▶ │ herp content │
│  (per machine)    │   enroll · pull defs · report  │ backup (mediator) │   read / write    │  collections │
└──────────────────┘ ◀───────────────────────────── └──────────────────┘                   └──────────────┘
   runs backups,          run-now / cancel              validates, resolves,                 backup · backupClient
   reports status         (long-poll channel)           reconciles stale jobs                backupJob · storage
```

The client never touches the herp content API. It authenticates only against
the service; the service holds the herp credentials and is the single point that
reads/writes the backup collections. This keeps clients minimal-privilege and
decoupled from the herp schema.

## Components

| Path | What it is |
|------|------------|
| [`server/`](./server) | The `herp-app-backup` mediator (Fastify, herp-app framework). Owns enrollment, backup definitions, job reporting and stale-job reconcile. Core-facing port `6100`, client API on `7100`. |
| [`client/`](./client) | The privileged Docker container deployed on each machine. Runs the backups (docker-based dumps + rclone), reports status. Near-zero-config. |
| [`DEPLOY.md`](./DEPLOY.md) | Building both images and rolling them out: app via the herp UI, clients per machine. |
| `apps/api/configurations/his/backup` | The herp-side config module (bundle `backup`): entities, fields, dashboard, displays, views, persona. See its [Readme](../../api/configurations/his/backup/Readme.md). |

## Data flow

1. **Enroll** — a client starts with only a service URL + shared enrollment
   token, posts its hostname, and receives a stable identifier it persists.
2. **Schedule** — the client pulls its backup definitions from the service and
   schedules them locally with cron (works behind NAT).
3. **Run** — on trigger (or a service `run-now` command) the client executes the
   pipeline, creating a `backupJob` and streaming progress/logs/heartbeats.
4. **Observe** — the service writes status, step, percentage, timing and client
   health onto the content collections; the backup dashboard renders them live.
5. **Reconcile** — jobs that stop sending heartbeats are marked `incomplete` by
   the service; the client aborts cleanly (and kills its containers) on shutdown.

## Getting started (local)

```bash
# 1. run the service (fills apiKey/secret on install)
pnpm --filter herp-app-backup dev

# 2. run a client pointing at it
BACKUP_SERVICE_URL=http://localhost:6103 \
BACKUP_ENROLLMENT_TOKEN=change-me-enrollment-token \
BACKUP_ENV=normal \
pnpm --filter herp-backup-client start
```

See each component's Readme for configuration and deployment details.
