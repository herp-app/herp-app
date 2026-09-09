---
"api": patch
"web": patch
---
admin: 🧩 Opening a root context (the first websocket connect of a session) no longer fails with "Cannot convert undefined or null to object" on an installation whose server config carries no `configurationValues` — the key is optional and defaults to an empty set.
