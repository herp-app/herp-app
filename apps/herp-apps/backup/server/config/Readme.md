# Backup — herp configuration module

The herp-side configuration for the backup system (bundle `backup`,
`Bundle.6438f93c9893109d5aaa5aea`). It defines the data model the
[backup service](../../../../services/backup) reads and writes, plus the
dashboard, displays and views that visualise it.

These `*.yml` files are the source of truth; they are not hand-edited in the
database. New `_hid`s are MongoDB ObjectIds (`herp-cli hid`).

## Entities

| Entity | Purpose | Key fields |
|--------|---------|------------|
| `backup` | A backup definition (what/where/when) | `name`, `client`, `storage`, `backupSchedule`, `pipeline`, plus operational `lastJob` / `lastRunAt` / `nextRunAt` |
| `backupClient` | A machine running a client container | `name`, `hostname`, `identifier`, `version`, `status` (online/offline/enrolling), `lastSeenAt`, `enrolledAt` |
| `backupJob` | A single backup run | `status`, `backup`, `logs`, plus telemetry `startedAt` / `finishedAt` / `durationMs` / `currentStep` / `stepIndex` / `stepTotal` / `percentage` / `lastHeartbeatAt` / `reason` |
| `storage` | An SMB or S3 target | `title`, `storageType` (smb/s3 block), `swappable`, `healthStatus`, `lastCheckedAt` |

The telemetry / health fields are populated at runtime **by the backup
service**, not entered by users. They drive the dashboard and the job display.

## Pipeline

A backup's `pipeline` is an ordered list of steps, each one of:
`fileBackup` (rclone copy), `command` (host command), `mongoDb` (mongodump),
`mysqlDb` (mysqldump). The client executes them in order and aborts on the
first failure.

## UI

- **Dashboard** `dashboardBackup` — the persona landing page: running/queued
  jobs, recent runs, and client connectivity, via three embedded views.
- **Displays** `jobDetailDisplay` — read-only job detail (status, progress,
  timing, reason, logs).
- **Views** — full CRUD tables (`backupBackup`, `backupClient`, `backupJobs`,
  `backupStorages`) plus dashboard views (`backupJobsRunning`,
  `backupJobsRecent`, `backupClientsOverview`). The jobs view exposes a read-only
  "View" action that opens `jobDetailDisplay`.
- **Forms** — one editable form per entity.
- **Persona** `backup-management` — menu tree under `backup.persona.yml`.

## File layout

```
backup/
  backup.bundle.yml          bundle metadata
  backup.persona.yml         persona + menu tree
  entities/                  the 4 entities
  fields/                    field definitions (by entity / feature)
  fieldWidgets/              custom widgets (status tags, schedule input)
  forms/                     editable forms
  displays/                  read-only displays
  views/                     table + dashboard views
  layouts/                   layouts referenced by forms/displays/dashboard
  dashboards/                the backup dashboard
  menus/                     standalone menu entries
```

## Note on dangling references

Shared system definitions (e.g. the `deleted` field
`Field__boolean.60758af6c22ee9738dd0898f` and the generic two-column form layout
`Layout.69bbb7886e7748fad098bdf1`) live outside this tree and resolve at runtime;
editors may flag them as unresolved.
