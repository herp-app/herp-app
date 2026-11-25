---
"api": minor
---

admin: 🧩 An app update keeps the sources other apps added to a timeline, for example the mails and orders in the timeline of a customer, and the search fields you or another app added to an entity. Before, the update of the app that owns them removed them.
admin: 🧩 An app update only rewrites the ymls it really changes. Comments you keep in the other ymls of the app stay. Before, one changed object made the update rewrite every yml of the app.
admin: 🐛 An app can deliver a field with several values (for example tags) together with the widget for it. On a fresh instance such an install failed with "Cannot read properties of undefined".
dev: 🧩 `sources.plugins` of a timeline is a configuration list now. An app docks a source into the timeline of another app with a config object of the timeline's hid, type, name and bundle and its `sources.plugins` entries. `removeConfigurationListEntry` with `list: sources` and the entity hid as `entry` takes one out.
dev: 🧩 The search fields of an entity (`search.fields`) are a configuration list too. An entity dock may carry `search.fields` for the fields it docks. `removeConfigurationListEntry` with `configType: entity`, `list: search` and the path as `entry` takes one out.
dev: 🧩 A configuration type describes the lists inside one of its keys itself, in its key rule: `merge: { lists: { plugins: { hid: "entity" } } }` names the list keys and what tells their entries apart, `variants: true` says the lists sit under a kind such as `table`. The merge of a delivery and the migrations know no type by name any more and ask the registry (`configurationListsOf`).
