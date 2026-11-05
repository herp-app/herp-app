---
"herp-connect": minor
---

dev: 🧾 `content.updateRaw(id, content, { skipVersion: true })` and `content.update(...)` save without recording a version (sent as the signed `?skipVersion=true`, the body stays the content). The core refuses it unless the app holds the special permission `Special__content__skipVersion` with update. Existing calls are unchanged; the option type is exported as `ContentUpdateOptions`.
