---
"api": minor
"web": minor
"herp-types": minor
---

admin: 🧩 An app update keeps what you added to a delivered form, display, dashboard, view or enumeration. Placements, header actions, table columns, row actions and enum items are merged now. Before, an update replaced them and your additions were gone. A serial field keeps your number format after the first install.
admin: 🧩 An app can add to objects of another app, for example a price field on the product of masterdata. The install review marks such objects with "adds entries" and names the fields or lists. The install is refused with a clear message when the other app is not installed.
dev: 🧩 An app delivers into its own bundle as owner. Its own bundle is the bundle of its manifest and every bundle whose bundle config it ships. A config object with the `bundle` of another app is a dock. A dock carries only `_hid`, `type`, `bundle`, `name` and what it adds: `fields` for an entity, the list keys for a form, display, dashboard or view (`layouts`, `actions`, `actionLayout`, `viewType`), `items` for an enumeration field. It may only place objects the app delivers in its own bundle, and it never creates or changes the target itself.
dev: ⚠️ A delivery only adds to these lists. An entry you stop delivering stays on the instance. Ship a `removeConfigurationListEntry` operation in a migration to take it out: `{ configType, name, bundle, list, entry }`, where `entry` is the hid the entry places or the item key.
dev: ⚠️ A new object in a bundle that is not the app's own is refused. Before, an app could create objects in any bundle.
admin: 🧩 Every placement of a form, display or dashboard has a stable id now (`_hid`, `Item.<24 hex>`). You do not see it in the designers. It makes sure an app update and your own changes never mix up two placements, also two texts in the same slot.
dev: 🧩 The slot mappings of `layouts` carry `_hid`. The API gives one to a placement saved without it and pairs an update with the stored placement by this id, not by its position. Ship the ids in your app ymls so a placement stays the same one on every instance. A client that updates a form without the ids no longer inherits omitted keys from the placement at the same position. Two placements of one layout with the same id are refused at install.
admin: 🔑 An app can give every user access to the content it brings. The install review lists these permissions under "Every user gets these permissions", and the first install adds them to the default user role. An update never adds any. A switch in the review step installs without the grant (`POST /api/apps/install/:id` with `{ "userRolePermissions": false }`).
admin: 🔑 The default user role has the same hid on every new instance (`Content__system__roles.6aff0cae5f1f00501e68f360`). Nobody can delete it. On an older instance it is the system role titled "User".
dev: 🔑 New manifest key `userRolePermissions`: a list of permissions like `permissions`. Only `allow` entries on the app's own content are accepted, `Content__<own bundle>` or one of its entities.
admin: ⚠️ The first start after this update writes the new placement ids into every form, display and dashboard yml of the instance. The content stays the same, but a rewritten yml loses its comments and its key order. Commit the configuration afterwards, so the ids stay the same on the next start.
