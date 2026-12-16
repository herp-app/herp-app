<img src="https://herp.app/herp-logo.svg" width="200">

# Shipping

Shipping is in development (version 0.1.0) and not ready for daily work yet.

It will hold delivery notes that are created from orders. Parcels, carriers and shipping labels
come later.

This version is the empty frame of the app: the manifest, the bundle and a process that starts and
connects to herp. It ships no entities, forms, menus or workflows yet.

How an app is built (what it is made of, the update rules, the developer loop) is written up in
the SDK's [Readme](../../../packages/herp-app/Readme.md).

## Layout

```
manifest.yml     identity, version, permissions
config/          the shipped bundle as plain yml
releases/        one markdown note per version
src/index.ts     the process: it starts and logs, nothing else yet
Dockerfile       WORKDIR is the contract: the core reads the package from there
```

## Develop

```
pnpm install
pnpm --filter herp-app-shipping dev     # runs against a local core on :5050
```
