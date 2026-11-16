---
"herp-app": minor
---

dev: 🧭 SDK: new `app.sidecar(name)` says where a sidecar the core started for the app is reached, as `{ host, port, url }`. It reads `HERP_SIDECAR_<NAME>_HOST` and `_PORT`, so an app does not build these names itself. When the core did not start the sidecar, for example when an admin switched it off or the app runs as a local dev process, it returns nothing and the app can fall back to a setting. A name the manifest does not declare throws. `sidecarAddress(name, env)` does the same for code without a `HerpApp`. The pdf app uses it now.
