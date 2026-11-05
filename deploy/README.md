# Deploying herp

The herp core ships as **one image** (`registry.his/herp/herp-app`) that serves the API and the
bundled web SPA. This folder holds everything needed to run it on herp-live with docker-compose.

## Files

| File | Purpose |
| --- | --- |
| `docker-compose.prod.yml` | the stack: core `app` + `mongodb` + `meilisearch` |
| `config.production.json` | the full server config, bind-mounted into the core (**must be complete**) |
| `.env.example` | copy to `.env`; holds the image tag and the Meili key |

## First deploy

1. Copy this folder to the server, then next to it provide:
   - `.env` — `cp .env.example .env` and fill in `HERP_TAG` and `MEILI_MASTER_KEY`.
   - `config.production.json` — edit the placeholders:
     - `server.jwtSecret` → a long random secret,
     - `search.apiKey` → the **same** value as `MEILI_MASTER_KEY` in `.env`,
     - `database.main` / `search.host` → leave as the service names unless you changed them.
   - `configurations/` — your existing his domain configuration (the yml folder).
2. Bring up the stack:
   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env up -d
   ```
3. Restore your MongoDB dump into the `mongo-data` volume, e.g.:
   ```bash
   docker compose -f docker-compose.prod.yml exec -T mongodb mongorestore --archive < your-dump.archive
   ```
4. Reach the core on `:5050` (or front it with Traefik — see the commented labels in the compose).

## Notes

- **`config.production.json` replaces the image's built-in `default.json` wholesale** (nconf loads
  one file store), so it must contain every key — not just overrides. `server.dev` must be `false`.
- Persistent state lives in the `herp-data` (blobs + assets), `mongo-data` and `meili-data` volumes;
  back these up together with `configurations/`.
- The serial counters behind `{{index(…)}}` (order numbers, SKUs, kanban weights) live in the main
  database (`_herp_counters`) since 0.9.0, so a database backup or dump carries them. A
  `configurations/indexes.yml` of an older core is imported on the first boot and renamed to
  `indexes.yml.imported`. Before rolling back below 0.9.0, write the file back with
  `pnpm --filter api export-counters` (in the image: `node build/cli/exportCounters.js`), or the
  older core starts every counter at 0.
- **Leave `herp-keys` out of every backup.** It holds Cloud Connect's instance key
  (`cloud.keyPath`, default `keys/cloud/instance.pem`), which lets the core speak for this
  installation to herp Cloud. A restored backup must not be able to do that. A lost key costs a new
  pairing, never data: disconnect the instance in herp Cloud, then in the System Manager
  disconnect locally and pair again with a new code; the instance id stays.
- **Back up `herp-secrets` on its own.** It holds the secret keyring (`secrets.keyPath`,
  `secrets/keyring.json`), the keys of every password and api key stored in herp. Keep its backup
  apart from the database backup: a dump of `mongo-data` together with the keyring opens every
  secret. Without the keyring the secrets are unreadable, so keep the recovery kit from the System
  Manager as well: an administrator downloads it once and confirms it as kept safe, after that it
  is not handed out again. To restore, put the kit file back at `secrets.keyPath` (mode 0600) and
  restart. Without `secrets.keyPath` the core refuses to store any secret. The keyring is made by
  the first secret stored, never at boot.
- Api key secrets (apps and users) live in the secret store. Without `secrets.keyPath` they stay
  as plain text in the database, as before 0.10; once a keyring is configured, the next start moves
  them into the store. Until then, treat database dumps and backups as credentials.
- Updating: bump `HERP_TAG` in `.env`, then `docker compose … pull && docker compose … up -d`.
- **The hourly app update check asks before it pulls.** It sends each managed app's registry one
  manifest HEAD to learn whether the tag moved, and pulls only the images that did; Docker Hub
  does not count a HEAD against its pull limit. The check and every pull are anonymous, so a
  managed app's image has to be pullable without a login. The check runs in the api process, not
  in the daemon: a registry behind a private CA such as `registry.his` needs that CA mounted into
  the api container and `NODE_EXTRA_CA_CERTS=/path/ca.pem` set on it. Without it the check logs
  one warning per restart and falls back to pulling.
