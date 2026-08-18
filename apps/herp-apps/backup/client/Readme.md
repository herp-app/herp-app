# hERP Backup Client

Runs backups on a host and reports to the **herp backup service**. It no longer
talks to the herp content API directly and no longer needs an account or a
hand-written `config.json` — it bootstraps from a single enrollment token.

## Run

The container needs host access to run docker-based backups, hence `--privileged`
and the host namespaces. Only two values are required:

The app serves this client API on port 7100 inside its container, and nothing reaches it until an
operator publishes that port under **Ports** on the app's page in herp — `BACKUP_SERVICE_URL` is
the host and port they chose there.

```
sudo docker run --rm --privileged -d --net=host --pid=host --ipc=host \
  --name backup \
  -e BACKUP_SERVICE_URL=http://your-herp-host:7100 \
  -e BACKUP_ENROLLMENT_TOKEN=your-shared-enrollment-token \
  -v /path/to/state/:/usr/src/app/configuration \
  registry.his/backup-client:latest
```

Or with compose, which is how the machines are set up: copy
[`docker-compose.yml`](./docker-compose.yml) and [`.env.example`](./.env.example) to the host (e.g.
`/home/his/docker-composes/herp-backup/`), fill the `.env`, and `docker compose up -d`. The state
volume is `./config` next to the compose file; the two required values are missing-variable-checked,
so a half-filled `.env` fails at `up` instead of at the first enrollment.

On first start the client enrolls (using the token + its hostname), receives a
stable identifier, and persists it to `configuration/state.json` in the mounted
volume. Restarts re-attach automatically.

## Configuration (environment)

| Variable | Required | Default | Purpose |
|----------|----------|---------|---------|
| `BACKUP_SERVICE_URL` | yes | — | Base URL of the backup service |
| `BACKUP_ENROLLMENT_TOKEN` | yes | — | Shared enrollment secret |
| `BACKUP_CLIENT_NAME` | no | hostname | Display name in herp |
| `BACKUP_HOSTNAME` | no | os hostname | Stable host identity for enrollment |
| `BACKUP_ENV` | no | `docker` | `docker` wraps host commands in nsenter |
| `BACKUP_STEP_TIMEOUT_MIN` | no | `180` | Per-step timeout (kills hung dump/rclone) |
| `BACKUP_JOB_TIMEOUT_MIN` | no | `360` | Whole-job timeout guard |
| `BACKUP_STATE_PATH` | no | `configuration/state.json` | Where the identity is persisted |

## Obscuring passwords for rclone

SMB passwords are stored obscured in herp. To obscure a password:

```
docker run -t --rm rclone/rclone obscure "your-password"
```

## Behaviour

- **Scheduling** stays local (node-cron) from definitions pulled via the service.
- **Concurrency lock**: a backup never runs twice at once.
- **Abort-on-first-failure**: a failed pipeline step fails the job immediately.
- **Timeouts**: hung steps/jobs are killed (incl. their docker container).
- **Graceful shutdown**: SIGTERM aborts running backups, kills their containers,
  and marks the jobs `incomplete`.
- **Heartbeats**: progress + liveness reported so the service can flag stale jobs.
```
