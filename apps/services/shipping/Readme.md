<img src="https://herp.app/herp-logo.svg" width="200">

# Shipping Manager

Manages parcels and calculates shipping costs — and doubles as the **reference service**: the
manifest, the Dockerfile and the migration files document the service contract inline, so copying
this folder with understanding is the fastest way to a new service.

How the pieces fit — what a service is made of, the update rules, the developer loop — is written
up in the SDK's [Readme](../../../packages/herp-service/Readme.md).

## Layout

```
manifest.yml     identity, version, permissions — what this service IS
config/          the shipped bundle as plain yml — state, not operations
migrations/      versioned history for updates (copied from a live herp's capture output)
releases/        one markdown note per version
src/index.ts     the process: form collaboration (a task example lives in the SDK's examples/)
Dockerfile       WORKDIR is the contract — the core reads the package from there
```

## Develop

```
pnpm install
pnpm --filter herp-service-shipping dev     # runs against a local core on :5050
```

Or containerised, the way it ships: build the image, push it to a registry the core's host can
reach (the add flow always pulls), add it in herp (Services → Add), install.
After a rebuild under the same version, use **Redeploy** on the service's manage page — that is
the dev loop; an update is only offered for a raised version.

## Ship a change

1. `config/` files show the new state.
2. A rename or backfill additionally ships as a migration under `migrations/`.
3. `releases/<version>.md` says what changed.
4. `version:` in the manifest goes up. One commit, all four.
