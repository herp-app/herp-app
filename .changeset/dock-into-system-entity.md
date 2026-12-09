---
"api": minor
---
admin: 🧩 An app can add fields of its own to an entity the system provides, such as the tenants. So the data of an app that belongs to a tenant lives on the tenant, not in a record of its own next to it.
admin: 🧩 The system's own fields of such an entity always stay. A file of the entity in the configuration, written by an app or by hand, only adds to them.
dev: 🧩 A dock into an entity of a system bundle validates against the entity the core seeds in code, and the delivery writes `system/entities/<name>.entity.yml` with the docked fields only. On load that file is laid over the system's entity: its keys win, the fields of both add up (`entities/systemEntities.ts`). Before, such a file replaced the entity and dropped every field it did not list.
dev: 🧩 The config writers and the delivery of an app find a bundle the system provides, which has no bundle yml, by its name and hid (`bundles/systemBundles.ts`).
