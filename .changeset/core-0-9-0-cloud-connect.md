---
"api": minor
"web": minor
---
admin: ☁️ Cloud Connect pairs the instance with herp Cloud. The System dashboard has a Cloud Connect card showing the pairing state, the instance address, the tunnel and the entitlement status. Roles holding the new `System__cloud: manage` pair, reconnect and disconnect there; `System__cloud: read` only shows the card.
admin: ☁️ A paired instance keeps one outbound connection to herp Cloud's relay and is reachable at `<slug>.cloud.herp.app`. Only the routes on the core's tunnel allowlist answer there, each with the caller's own token and permissions. Every tunnelled request is written to the tunnel audit log. An api key is usable through the tunnel only after an administrator sets its new `cloudAccess` flag.
admin: 🔑 The instance's identity key is stored at `cloud.keyPath` (default `keys/cloud/instance.pem`). Mount that folder as its own volume, outside the backups, so that the identity survives an update and is never copied with a backup.
dev: ☁️ Cloud Connect foundations: cloud settings, instance identity and tokens, the cloud anchor with herp Cloud's signing key and a clock check, the cloud-api client, entitlement verification, the envelope pipeline (allowlist, bearer bridge, guard, limits) and the tunnel socket with heartbeats and jittered reconnects; the tunnel refuses to dial while socket debug logging is on.
