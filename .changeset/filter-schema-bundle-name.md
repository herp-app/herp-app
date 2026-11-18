---
"api": patch
---

admin: 🩹 A role that may read only some entities now gets the filter form of a list also when the request names the bundle by its id. Before, `GET /api/content/<bundle>/<entity>/filter-schema` answered 403 for such a role. The api now checks the right against the bundle name, like on every other content route.
dev: 🗂️ `ContentResolver.getFilterSchema` first turns the bundle into its name with `_getBundleName`. The right, the content schema, the dynamic filter entries and the unqueryable paths all use the name. A bundle hid that does not exist now fails the same way as on the other content routes.
dev: 🗃️ `ViewResolver` caches the aggregate filter entries of a view under the bundle name from the content schema, no longer under the bundle hid of the entity. Before, the same entries were cached twice, once under the hid and once under the name.
