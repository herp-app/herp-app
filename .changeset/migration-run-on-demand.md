---
"api": patch
---

dev: ⚙️ A migration can be run on demand by its `_mid` through `POST /api/system/migrations/:mid/run`, gated like a restart: the core executes it from disk right away, records it as applied on success and returns a failure instead of recording it, so an operator sequence that owns the order — a nightly rebuild running its data migrations only after an external sync — no longer needs a second boot, and a failed on-demand run never turns into a boot-killing retry.
