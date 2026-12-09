---
"herp-app-integrator": minor
"herp-connect": minor
---

admin: 🔕 The integrator has a new task "Sync everything without workflows". It is the same run as "Sync everything", but herp starts no workflow for its writes. It is meant for a nightly rebuild whose derived values are rebuilt afterwards on purpose. The integrator asks for the new permission "Write without starting workflows". Update the app in herp to grant it, on a core that knows the permission.
dev: 🔕 herp-connect: `createRaw`, `create`, `updateRaw`, `update`, `deleteRaw` and `delete` take `skipWorkflowTriggering` in their options. It is sent as `?skipWorkflowTriggering=true` in the signed request target, next to `skipVersion` on an update (new type `ContentWriteOptions`).
dev: 🔕 Integrator: `SyncAllOptions` and `SyncRunOptions` take `skipWorkflowTriggering`. During such a bulk run every create and update goes through `withoutWorkflowTriggering(herp)`, the writes of the table hooks included. A connector without `updateRaw` refuses such a write.
