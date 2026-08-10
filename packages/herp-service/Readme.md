# herp-service

The SDK a herp service is built on. A service is a self-contained process in its own container: it
never extends the herp API — it talks to the core through generic endpoints with the credentials it
is handed at install, and everything it *ships* (configuration, migrations, release notes) is
declared by files, not by code.

The best reference is a real one: [apps/services/shipping](../../apps/services/shipping) is a
complete service whose manifest and Dockerfile document the contract inline. A minimal runnable
example lives in [examples/simple_service](./examples/simple_service).

## What a service is made of

```
my-service/
├── manifest.yml        # what the service IS — identity, version, permissions, paths
├── icon.svg            # its face — svg or png, ≤256 KB; shows in the list and as the
│                       # service user's avatar (icon.png works too, or `icon:` in the manifest)
├── config/             # what it SHIPS — bundle configuration as plain yml (state, not operations)
├── migrations/         # versioned history for updates — NNNN__name.migration.yml
├── releases/           # release notes per version — <version>.md
│   └── assets/         # images the notes reference, relative paths — shipped, never fetched
├── src/index.ts        # what it DOES — the process
└── Dockerfile          # how it runs — WORKDIR is the contract, see below
```

### manifest.yml

```yaml
name: my-service            # lowercase letters, digits, "_", ".", "-" — max 32 chars.
                            # The service's registered identity, and its user's address
                            # (<name>@herp.app). What a managed container actually runs and
                            # is addressed under is the ALIAS chosen — or derived from the
                            # image — at Services → Add, held to this same rule ("-next" is
                            # reserved there for update candidates).
label: My Service
description: What this service does, in one line.

hid: Microservice.<24 hex>  # the service's identity — never change it
bundle: Bundle.<24 hex>     # the bundle it owns

version: 1.0.0              # semantic, MAJOR.MINOR.PATCH. Updates, migrations and release
                            # notes are all keyed by it — raise it in the same commit that
                            # changes what the service ships.

permissions:                # what the service asks to be allowed to do; the operator sees
  - label: My Data          # this list before installing
    type: allow
    schema: Content__mybundle
    actions: [all]
```

The parser validates all of this at your own startup — a broken manifest never leaves your desk.
Everything the file means is shared code between the SDK and the core
(`herp-types/service`), so the two can never disagree about a package.

### config/ — ship state, not operations

Put the bundle's configuration files in `config/` exactly as they look in a herp configurations
tree (entities, fields, views, forms, …). The core derives idempotent ensure-operations from them
at install: it merges into what exists, shows the operator per object what would change, and a
re-install that changes nothing writes nothing. Ship the *current* state — after a rename, the
files carry the new name; the move itself is a migration's job.

### migrations/ — versioned history for updates

A fresh installation gets the state and runs **no** migrations. An update runs every migration
between the installed and the new version, in order. So a migration exists for the one thing state
cannot express: a change to something that already exists — a rename, a backfill, a data move.

The workflow is copy-based: make the change in a running herp (the designer writes a migration
file into `configurations/<bundle>/migrations/`), copy that file into your service's
`migrations/`, give it a `version:` — the version that ships it — and a speaking filename
(`0002__rename-active.migration.yml`). The core strips its own bookkeeping (`_mid`, `source`,
`sequence`) and re-mints it on the receiving side.

Rules, all enforced at your startup or at the operator's review — never silently:

- `version` must be semantic and must not exceed the manifest's version.
- Allowed operations: everything `ensure*`, plus `addField`, `removeField`, `renameField`,
  `changeFieldType`, `setDefault`, `renameEntity`, `removeEntity`. No `script`, no
  `databaseScript`, nothing in the `system` bundle.
- Every target (entity, `setDefault` field) must exist — or arrive in the same delivery.

### releases/ — one note per version

`releases/1.1.0.md`, markdown with optional frontmatter (`title`, `date`, `breaking: true`).
The operator reads exactly the notes of the versions an update covers. Broken frontmatter renders
as plain markdown — prose can never fail an install.

Images work when they ship with the package: `![the new list](assets/list.png)` next to the notes
(svg/png/jpeg/gif/webp, ≤512 KB each, at most 12 per package — the whole releases folder has to fit
the 8 MB an image read allows). They travel with the review and render from the delivered bytes —
an external URL is never fetched (a changelog must not learn when an operator reads it) and shows
as its alt text instead. A referenced file that is missing fails at startup, like a declared icon;
the core reading an already-published image is tolerant and renders such a note's alt text.

## The process

```ts
import HerpService from "herp-service";

// Identity, version, permissions and the shipped folders all come from manifest.yml,
// read from the working directory.
const service = new HerpService<MyConfigShape>();

// Everything that needs credentials belongs in onReady: a managed container starts
// BEFORE it is installed, and this fires once the credentials have arrived.
service.onReady(async () => {
    await myStartupWork(service.connector);
});

// A task the operator can run from the manage page.
service.task({ name: "resync", title: "Resync everything", path: "/tasks/resync" });

// A workflow node users can wire into their flows.
service.node({ name: "calculate", label: "Calculate", inputs: { /* field defs */ } });

await service.service.start();
```

`service.connector` is the authenticated connection to the core, `service.service.fastify` the
underlying fastify instance for your own routes, `service.configuration` the config manager backed
by the mounted `configuration/config.json` — which is also where the core writes your credentials
at install. Never commit that file with real values.

## The Dockerfile contract

`WORKDIR` is where the core looks: it reads `manifest.yml` and the shipped folders out of the
image — without running it — from the image's working directory, and it bind-mounts the service's
persistent `configuration/` folder there. Copy the manifest and the shipped folders into the
`WORKDIR`, and read [apps/services/shipping/Dockerfile](../../apps/services/shipping/Dockerfile)
for the layering that makes rebuilds fast.

## The loop

### Develop from a checkout — no container

The fastest loop needs no image at all: run the process directly, next to its manifest, against a
local core.

```
cd my-service
tsx watch src/index.ts        # or: pnpm dev, if the package defines it
```

On start the process registers itself at the core (`http://localhost:5050` by default) and appears
under Services as an *external* service — one whose process is yours, not the core's. Install it
there once: the core asks the running process what it ships (`GET /install`), you review, and the
credentials arrive over `POST /install` — the SDK persists them into `configuration/config.json`
next to the manifest and fires `onReady`. Git-ignore that folder; it is this instance's, never the
repository's.

From then on the loop is just saving: `tsx watch` restarts on every change, the restart
re-registers, and label, version and endpoints refresh on the record immediately. No redeploy, no
image, no registry.

Where things are is configuration, not convention — all optional:

| | default | override |
|---|---|---|
| core address | `http://localhost:5050` | `HERP_API_HOST` / `HERP_API_PORT` env, or `service.connection` in config.json |
| own port | `6100` | `service.server.port` in config.json |
| registered host | `localhost` | `HERP_SERVICE_HOST` env |

Changes to the *shipped* config folder follow the same rule as everywhere: the version decides.
Bump the manifest version, let the restart re-register it, and the update appears — or use
"Reapply configuration" on the manage page while the package still matches what was installed.

### Run it the way it ships — the image

**First run:** build the image and push it to a registry the core's host can reach (an internal
one counts — the add flow always pulls, a tag that only exists in your local daemon is not
enough). Then add it in herp (Services → Add): the core pulls it, reads the package, and the
operator reviews and installs. Nothing of your code executes before the install: credentials are
written into the mount first, the container starts last.

**Daily loop (code):** rebuild the image under the same tag, then **Redeploy** on the service's
manage page — the container is recreated from the image as it is on the host. Same version, no
review, no update: a redeploy changes nothing about what is installed.

### Ship a change — either way

1. Change the `config/` files to the new state.
2. If something existing moves — rename, backfill — copy the migration in and version it.
3. Add `releases/<version>.md`.
4. Raise `version:` in the manifest. One commit, all four.

The operator sees the update, reads exactly your note, reviews per object what changes, and
applies: migrations first (they act on the old shape), then the state, then a candidate container
proves the new version boots before the old one is replaced.

**Drift repair:** the manage page's "Reapply configuration" puts the delivered state back — under
the consent already given; a changed package is refused and goes through an update.
