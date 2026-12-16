# Backup: install and update

The backup system has two halves: the **app** that the core runs
([`herpapp/backup`](https://hub.docker.com/r/herpapp/backup)), and the **client** that runs
on every machine being backed up
([`herpapp/backup-client`](https://hub.docker.com/r/herpapp/backup-client)). Usually the herp server
itself is one of these machines. Both images are built by the release pipeline, see
[../../../docs/RELEASING.md](../../../docs/RELEASING.md).

## 1. Install the app (herp UI)

Nothing of the app runs until the last of these steps.

1. **Apps → Add**, image `herpapp/backup`. The core pulls it and reads the package
   out of the image without starting it. The alias it derives (`backup`) becomes the container name,
   its network alias and the name of its folder on the host — keep it.
2. **Review & install.** The review lists the permissions and the port the app asks for. Installing
   applies the configuration, creates the app's user and writes its credentials — the container
   starts as the last step.
3. **Ports.** On the app's page, map container port **7100** to a host port, and to a bind address if
   it should only be reachable on one interface. Nothing is published before this. The mapping binds
   when the container is next created, so **redeploy** afterwards.
4. **Enrollment token.** On the herp server, in
   `<containerRuntime.appDataPath>/<alias>/configuration/config.json`, add the app's own block next to the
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

Port 6100 stays internal throughout: it carries `/install`, `/health` and the app's tasks, and only
the core's network reaches it.

## 2. Roll out clients

One container per machine to be backed up. It needs the host to run docker-based dumps, hence the
privileged flags:

```bash
sudo docker run -d --restart unless-stopped \
  --privileged --net=host --pid=host --ipc=host \
  --name backup \
  -e BACKUP_SERVICE_URL=http://<herp-host>:<published-port> \
  -e BACKUP_ENROLLMENT_TOKEN=<the token from step 1> \
  -v /srv/backup-client:/usr/src/app/configuration \
  herpapp/backup-client:latest
```

- `BACKUP_SERVICE_URL` is the host and port the operator published in step 1 — **not** 6100, and not
  the herp UI's address.
- The mounted folder holds `state.json` with the identifier the client receives on enrollment. Keep
  it: without it a restarted client re-enrolls (it re-attaches by hostname, so it does not duplicate
  its record, but the volume is what makes that reliable).
- For a machine that is kept as configuration rather than a command line, the same thing as a compose
  file ships with the client: [client/docker-compose.yml](./client/docker-compose.yml) +
  [client/.env.example](./client/.env.example), state volume `./config` next to it.
- `--net=host` means the client's hostname is the machine's, which is what the record is keyed by.
  Override with `BACKUP_HOSTNAME` if a machine needs a different identity. The remaining variables
  (timeouts, display name, state path) are in [client/Readme.md](./client/Readme.md).

Check in herp under **Backup → Clients**: the machine appears with `status: online` and its version
after the first enrollment.

## 3. First backup

1. Create a **storage** record (SMB or S3). SMB passwords are stored obscured — produce the value with
   `docker run -t --rm rclone/rclone obscure "<password>"`.
2. Create a **backup** record: the client, the schedule, the storage, and the pipeline steps
   (`fileBackup`, `command`, `mongoDb`, `mysqlDb`).
3. Trigger it with **run now** and watch the job: step, percentage and the log stream in on the
   dashboard. A job whose client dies is marked `incomplete` after `staleJobMinutes`.

## 4. Updating

**App:** in herp, check for updates → review → update. The core runs a candidate container, waits for
it to report the new version, and only then replaces the running one.

**Client:** on each machine `docker pull` and recreate the container. Clients are
independent of the app's version; the app tolerates an older client, and the client's reported version
on the record is how you find the ones still to do.
