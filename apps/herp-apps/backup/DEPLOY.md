# Backup: build & deploy runbook

The operational steps for both halves of the backup system: the **app** the core runs
(`registry.his/herp/backup`), and the **client** that runs on every machine being backed up
(`registry.his/backup-client`). For the core's own release flow see
[../../../docs/DEPLOY.md](../../../docs/DEPLOY.md) — the build-host prerequisites below are the same ones.

Three roles are assumed: a **build host** (builds and pushes the images), the **herp server** (runs
the app container, managed by the core), and one or more **backup clients** (the machines whose data
is backed up — including, usually, the herp server itself).

## Prerequisites (build host)

- `registry.his` reachable with write access, presenting its **own** TLS certificate. Verify:
  ```bash
  echo | openssl s_client -connect <ip>:443 -servername registry.his | openssl x509 -noout -subject
  ```
  `CN=TRAEFIK DEFAULT CERT` means the registry's router is not active and every push will fail.
- A buildx builder on the `docker-container` driver (`docker buildx ls` → e.g. `xbuilder`) that
  **trusts the internal `*.his` root CA**. The BuildKit container has its own trust store; the steps
  to add the CA are in [../../../docs/DEPLOY.md](../../../docs/DEPLOY.md).

## 1. Build & push the app

The build context is the **repo root** — the app depends on the `herp-app` / `herp-connect` /
`herp-types` workspace packages, so the whole workspace has to travel with it.

```bash
docker buildx build --builder xbuilder \
  --platform linux/amd64,linux/arm64 \
  -f apps/herp-apps/backup/server/Dockerfile \
  -t registry.his/herp/backup:1.0.0 \
  -t registry.his/herp/backup:latest \
  --push .
```

Tag it with the version from [server/manifest.yml](./server/manifest.yml) — that version, not the
digest, is what the core compares against what is installed. Multi-arch needs `--push`: a manifest
list cannot be loaded into the local image store. For a single-arch smoke test build without the
registry:

```bash
docker build -f apps/herp-apps/backup/server/Dockerfile -t backup-app:local .
docker run --rm -p 6100:6100 -p 7100:7100 backup-app:local
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:6100/health   # 200
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:7100/install  # 404 — the public port
                                                                        # carries no SDK endpoints
```

## 2. Build & push the client

Self-contained: its own `package.json`, no workspace packages, so the context is the client folder.

```bash
docker buildx build --builder xbuilder \
  --platform linux/amd64,linux/arm64 \
  -f apps/herp-apps/backup/client/Dockerfile \
  -t registry.his/backup-client:2.0.0 \
  -t registry.his/backup-client:latest \
  --push apps/herp-apps/backup/client
```

Keep the tag in step with `CLIENT_VERSION` in [client/src/config.ts](./client/src/config.ts) — the
client reports it on enrollment and it shows on the `backupClient` record, which is how an operator
tells an old client from a current one.

## 3. Install the app (herp UI)

Nothing of the app runs until the last of these steps.

1. **Apps → Add**, image `registry.his/herp/backup:1.0.0`. The core pulls it and reads the package
   out of the image without starting it. The alias it derives (`backup`) becomes the container name,
   its network alias and the name of its folder on the host — keep it.
2. **Review & install.** The review lists the permissions and the port the app asks for. Installing
   applies the configuration, creates the app's user and writes its credentials — the container
   starts as the last step.
3. **Ports.** On the app's page, map container port **7100** to a host port, and to a bind address if
   it should only be reachable on one interface. Nothing is published before this. The mapping binds
   when the container is next created, so **redeploy** afterwards.
4. **Enrollment token.** On the herp server, in
   `<containerRuntime.appDataPath>/<alias>/configuration/config.json` (production:
   `/srv/assets/herp/apps/backup/configuration/config.json`), add the app's own block next to the
   `connection` the core wrote:
   ```jsonc
   {
     "app": {
       "connection": { "...": "written by the install" },
       "app": {
         "enrollmentToken": "<a long random secret>",
         "staleJobMinutes": 15
       }
     }
   }
   ```
   Then restart the container. Without the token the app runs but refuses every enrollment — which is
   the safe default, not a bug.

> The app currently ships **no bundle configuration**: the `backup` entities, fields, views and the
> dashboard still live in the core's configuration tree (`configurations/his/backup`). They have to be
> present on the target instance already — installing the app does not deliver them.

Port 6100 stays internal throughout: it carries `/install`, `/health` and the app's tasks, and only
the core's network reaches it.

## 4. Roll out clients

One container per machine to be backed up. It needs the host to run docker-based dumps, hence the
privileged flags:

```bash
sudo docker run -d --restart unless-stopped \
  --privileged --net=host --pid=host --ipc=host \
  --name backup \
  -e BACKUP_SERVICE_URL=http://<herp-host>:<published-port> \
  -e BACKUP_ENROLLMENT_TOKEN=<the token from step 3> \
  -v /srv/backup-client:/usr/src/app/configuration \
  registry.his/backup-client:2.0.0
```

- `BACKUP_SERVICE_URL` is the host and port the operator published in step 3 — **not** 6100, and not
  the herp UI's address.
- The mounted folder holds `state.json` with the identifier the client receives on enrollment. Keep
  it: without it a restarted client re-enrolls (it re-attaches by hostname, so it does not duplicate
  its record, but the volume is what makes that reliable).
- `--net=host` means the client's hostname is the machine's, which is what the record is keyed by.
  Override with `BACKUP_HOSTNAME` if a machine needs a different identity. The remaining variables
  (timeouts, display name, state path) are in [client/Readme.md](./client/Readme.md).

Check in herp under **Backup → Clients**: the machine appears with `status: online` and its version
after the first enrollment.

## 5. First backup

1. Create a **storage** record (SMB or S3). SMB passwords are stored obscured — produce the value with
   `docker run -t --rm rclone/rclone obscure "<password>"`.
2. Create a **backup** record: the client, the schedule, the storage, and the pipeline steps
   (`fileBackup`, `command`, `mongoDb`, `mysqlDb`).
3. Trigger it with **run now** and watch the job: step, percentage and the log stream in on the
   dashboard. A job whose client dies is marked `incomplete` after `staleJobMinutes`.

## 6. Updating

**App:** raise the version in [server/manifest.yml](./server/manifest.yml), build and push under the
new tag, then in herp: check for updates → review → update. The core runs a candidate container,
waits for it to report the new version, and only then replaces the running one. A rebuild under the
*same* version is not an update — that is a redeploy.

**Client:** push a new tag, then on each machine `docker pull` and recreate the container. Clients are
independent of the app's version; the app tolerates an older client, and the client's reported version
on the record is how you find the ones still to do.
