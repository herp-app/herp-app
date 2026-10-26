---
"api": minor
"web": minor
---
admin: 🏢 App nodes run in the job's tenant: the core hands an app node the tenant its job runs in, so what the app reads and writes for that job — its templates, a mailbox, the records it stores — belongs to that tenant. Jobs of a scheduled-query trigger run in the tenant of the record that matched.
admin: 🔁 An app node inside a loop gets its own idempotency key for every pass, so a later pass is no longer mistaken for a re-run of the first (one mail per record goes out per record).
