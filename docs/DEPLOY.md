# herp release & deploy runbook

The operational steps to take herp from a green working tree to a running instance on herp-live.
For the versioning / changeset flow see [RELEASING.md](RELEASING.md); for the server-side compose
see [../deploy/README.md](../deploy/README.md).

Two machine roles are assumed: a **build host** (where the image is built and pushed) and the
**herp-live server** (where the stack runs). The core image is `registry.his/herp/herp-app`.

## 1. CI gate — must be green before a release

Run from the repo root. Nothing below should be skipped for a release build.

| Task | Command | Expect |
| --- | --- | --- |
| Install | `pnpm install --frozen-lockfile` | lockfile unchanged |
| Type-check (api) | `pnpm --filter api run type-check` | 0 errors |
| Type-check (web) | `pnpm --filter web exec tsc --noEmit` | 0 errors |
| Type-check (packages) | `pnpm --filter herp-types --filter herp-context --filter herp-expressions exec tsc --noEmit` | 0 errors |
| Unit tests | `pnpm turbo run test --filter=api --filter=web --filter=herp-app` | all pass |

Notes:
- The test gate is **api + web + herp-app**. `herp-connect` ships integration tests that need a
  live herp server (`pnpm --filter herp-connect test:integration`), run separately, not in this gate.
- `herp-context` / `herp-expressions` have no unit tests.

## 2. Version & release notes

See [RELEASING.md](RELEASING.md) for detail. In short, from the repo root:

```bash
node scripts/buildReleaseNotes.mjs <version>   # assemble apps/api/releases/<version>.md
pnpm changeset version                          # bump api/web package.json + CHANGELOG
```

Review `apps/api/releases/<version>.md` and the CHANGELOGs, then commit.

## 3. Build & push the image (build host)

The build context is the **repo root** (the whole workspace is needed). The builder installs deps,
compiles the api, builds and bundles the web SPA, and prunes to a production deployment.

Multi-arch (amd64 + arm64) straight to the registry:

```bash
docker buildx build --builder xbuilder \
  --platform linux/amd64,linux/arm64 \
  -f apps/api/Dockerfile \
  -t registry.his/herp/herp-app:<version> \
  -t registry.his/herp/herp-app:latest \
  --push .
```

Single-arch local build (for a smoke test before pushing):

```bash
docker build -f apps/api/Dockerfile -t registry.his/herp/herp-app:<version> .
```

Prerequisites:
- `registry.his` reachable with write access, and it must present its **own** TLS certificate.
  Verify with `echo | openssl s_client -connect <ip>:443 -servername registry.his | openssl x509
  -noout -subject` — if it says `CN=TRAEFIK DEFAULT CERT`, the registry's Traefik router/cert is not
  active and any push fails with a hostname mismatch; fix the routing first.
- A buildx builder with a `docker-container` driver (`docker buildx ls` → e.g. `xbuilder`).
- That builder must **trust the internal `*.his` root CA**, or the push fails with `x509:
  certificate signed by unknown authority`. The BuildKit container has its own trust store, so add
  the CA to it and restart it once:
  ```bash
  bkc=buildx_buildkit_xbuilder0
  docker exec "$bkc" mkdir -p /usr/local/share/ca-certificates
  docker cp <his-root-ca>.crt "$bkc:/usr/local/share/ca-certificates/his-root.crt"
  docker exec "$bkc" sh -c 'cat /usr/local/share/ca-certificates/his-root.crt >> /etc/ssl/certs/ca-certificates.crt'
  docker restart "$bkc"   # BuildKit caches the cert pool at start — restart to pick it up
  ```

### Smoke test a freshly built image

```bash
docker network create herp-smoke && docker run -d --name m --network herp-smoke mongo:7
docker run -d --name c --network herp-smoke -p 5051:5050 \
  -v "$PWD/deploy/config.production.json:/usr/src/app/serverconfig/config.production.json:ro" \
  registry.his/herp/herp-app:<version>
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:5051/    # expect 200, SPA served
docker rm -f c m && docker network rm herp-smoke
```
(For the smoke test point `database.main` at `mongodb://m:27017/herp` and keep `server.dev:false`.)

## 4. Deploy (herp-live)

Full instructions in [../deploy/README.md](../deploy/README.md). First deploy, on the server, next
to `docker-compose.prod.yml`:

1. `cp .env.example .env` and fill `HERP_TAG` + `MEILI_MASTER_KEY`.
2. Provide a complete `config.production.json` (jwtSecret, Meili key = `MEILI_MASTER_KEY`, `dev:false`).
3. Provide the `configurations/` folder (the his domain config).
4. `docker compose -f docker-compose.prod.yml --env-file .env up -d`
5. Restore the MongoDB dump into the `mongo-data` volume.

## 5. Ship a small update

```bash
# on the build host
node scripts/buildReleaseNotes.mjs <next-version> && pnpm changeset version   # new notes + bump
git commit -am "release <next-version>"
docker buildx build --builder xbuilder --platform linux/amd64,linux/arm64 \
  -f apps/api/Dockerfile -t registry.his/herp/herp-app:<next-version> \
  -t registry.his/herp/herp-app:latest --push .

# on herp-live
sed -i 's/^HERP_TAG=.*/HERP_TAG=<next-version>/' .env
docker compose -f docker-compose.prod.yml --env-file .env pull
docker compose -f docker-compose.prod.yml --env-file .env up -d
```

The core detects the version change at boot, runs any shipped migrations exactly once, and stamps
the new version. Data (blobs, mongo, meili, configurations) persists across the update in its
volumes.
