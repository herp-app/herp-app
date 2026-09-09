---
"herp-app": patch
---
dev: 🧩 The `app` settings namespace defaults to an empty object, so an app reading its own settings no longer crashes on a fresh installation whose config carries only the connection the core wrote. The dead `app.id` is gone from the configuration type.
