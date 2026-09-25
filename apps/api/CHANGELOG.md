# api

## 0.8.5

### Patch Changes

-   9ac222b: ⚙️ A migration can be run on demand by its `_mid` through `POST /api/system/migrations/:mid/run`, gated like a restart: the core executes it from disk right away, records it as applied on success and returns a failure instead of recording it, so an operator sequence that owns the order — a nightly rebuild running its data migrations only after an external sync — no longer needs a second boot, and a failed on-demand run never turns into a boot-killing retry.
-   9ac222b: 🔐 The role form edits permissions in a matrix instead of a free-typed list: every permission the system registers as a row, grouped by schema (`Content › masterdata › products`, with the bundle and root levels as rows of their own), the actions as columns. A click cycles grant → deny → clear, a broader grant shows as inherited, filter lines hold grants for matching records only, and search, group filter and "granted first" keep long installations readable. The catalogue comes from the new `GET /api/permissions`; workflows register their execute chain (all workflows, a bundle, a workflow, a trigger key) so it can be granted there.

    🐛 A role holding `execute` on a workflow without `read` lost the workflow from its menus, and the trigger button navigated nowhere on click. The menu now carries the workflow as a bare hid (the button asks the api itself, gated by execute), and a menu whose workflow is missing shows a locked button with the reason instead of a dead one; a trigger whose metadata is still loading or failed shows that too.

    🔐 A bare reference hid needs no read rights on the referenced type anymore — an order names its customer to a role without customer rights, a populated customer still needs them. Relations a role must not see are hidden with a field deny on the document that holds them.

## 0.8.4

### Patch Changes

-   🧯 A failed app node names the reason the app gave ("Gotenberg is not reachable") instead of only its status code, so a job error says what to fix.
-   🪟 An ask-user node chooses how wide its dialog opens — small, medium, large or full width, each still yielding to a smaller screen — so a form with wide content stops scrolling sideways.
-   def7b59: 🔐 An app's consent digest no longer depends on the order the package's keys arrive in, so an app installed from its own endpoint and deployed as a managed container verifies against its image instead of being refused with "does not hash to the recorded consent". A consent recorded under the previous digest no longer verifies: install or update the app once through the UI, which records the current one.
-   🔤 The machine-name widget can be told which field it derives from (`sourceField`, `label` as before), so an entity that names its readable title differently fills its key field too.
-   📎 A workflow can file a produced document: the new Add-asset node stores a file as an asset and attaches it to a record's field, taking an app node's file reference, an inline payload or an existing asset — and an app hands its document over without the bytes travelling through the persisted job context.
-   📎 `app.file()` parks a produced file and returns the reference a node publishes, so the core's Add-asset node fetches the bytes and the app needs no asset permissions of its own.
-   🏢 Reads can name a tenant (`X-Tenant`), cache key included, so an app acting for a job looks up that job's records instead of the default tenant's.
-   🧰 A new "Setup" persona holds what admins set up — document templates, stationery, carriers, AI tasks — with its own menu and dashboard, so apps dock their configuration areas there and the Administration menu stays about running the installation.
-   🕰️ The update node can write without recording a version, so totals and texts a workflow writes back stay out of a record's history while triggers, clients and search still see the change.

## 0.8.3

### Patch Changes

-   12ad70c: 👤 A workflow's app node forwards the job's user (its runAs, else the one who triggered it) to the app under `x-herp-caller`, and the app SDK hands it to the node's execute handler as `request.caller` — so what an app stores in a workflow run can name that user as its author instead of the app.
-   14b0107: 👤 The app proxy forwards the authenticated user to the app under the `x-herp-caller` header (`APP_CALLER_HEADER` / `callerOf` in `herp-types/utils`), dropping whatever a client claimed under that name, so an app can act in the user's name — a calculation result names the user who asked for it as its author instead of the app.
-   99284c0: 👤 A caller holding the createdFields override keeps the author it names even without read permission on the users entity: the field-level filter no longer strips the createdBy/updatedBy references for the missing read right, so an app writing in the asking user's name is not stamped as the author itself.
-   99284c0: 👤 The versions and the "latest changes" name the record's author: a write whose author was set through the createdFields override (an app writing in the asking user's name, an import replaying the source's editor) is announced on the content bus with that author as the actor, not the acting account.

## 0.8.2

### Patch Changes

-   c9fc12f: 📣 Every write of an app record (install, update, registration) is announced as `app:update` under the source `["app", <hid>]` on the event bus, so a browser can refresh what the app delivers.
-   99b206a: 🔌 An app installed, re-registered or moved after the api came up is reachable at once: the app proxy is one wildcard route per kind (`/apps/<app>/ui`, `/apps/<app>/api`) that looks the app's address up per request instead of registering a fixed upstream per app at boot. An unknown app answers 404, one without a running instance 503.

## 0.8.1

### Patch Changes

-   🔁 App containers started by the core come back after a host or Docker restart; an app stopped through the core stays stopped.
-   5ecb508: 🛡️ An app record deployed as configuration before the app was installed on this host (no instance, no host or port) no longer crashes the api at boot: the proxy for it is skipped with a warning until the app is installed.
-   1dc0c50: 🐛 A record populated through a reference (a product's price calculation, say) shows its current values after it was edited: the reference cache took the record's hid from the event slot that a content write fills with the before/after documents, so an edited record kept its old values there until the api restarted.
-   5ecb508: 🔄 The url of an app widget's bundle carries the app's installed version, so after an app update the browser fetches the new bundle instead of serving the previous one from its cache.

## 0.8.0

### Minor Changes

-   0017a56: 🖼️ App-provided widgets sit in a form like the built-in ones: the web draws the frame around an app input widget — a card with label and description for a document field, an outlined fieldset for any other — and labels an app display widget like every core display. The frame is configuration, not widget code: a widget type names its default (`frame`), every instance offers `hideLabel` and `frame` (inputs) or `displayLabel` (displays) in the designer, injected into the type's configuration schema by the api. Widget SDK 1.2.0.

### Patch Changes

-   2f5ac11: 🧭 The Administration persona is listed after all other personas by default instead of second. Reordering the personas in the menu designer still decides the order.
-   0017a56: 🗂️ The backwards-reference list widget can drop its outlined fieldset (`frame: none`) and show every referenced record as a card (`itemDesign: card`) — both options in the designer, so a list of positions reads like a stack of cards instead of rows in a box.
-   212680d: 🧩 A configuration file that overrides a system-provided configuration (the Home dashboard, say) now replaces it entirely. It used to be merged into the built-in one by position, so the built-in greeting's hour condition landed on the first placement of an installation's own layout and hid it outside those hours.
-   5839ab4: 🧩 Reordering fields in the form, display, dashboard, view, layout or menu designer no longer hands a placement the widget or condition of whatever sat at its position before: a cleared override sent as `null` now really clears. The config resolvers built the update twice (once themselves, once in the service against the stored record), and the second build read the cleared key as "unchanged".
-   4961f93: 📅 Dates switch between the exact timestamp and "5 minutes ago" with a click; the other form stays in the tooltip. The choice is remembered per place — a date widget, a timeline — so switching one never changes another. The date display widget got a "Default display" option (absolute or relative); the separate relative widget is legacy and renders through the same component.
    `FieldWidgetType.6a0000000000000000000088` (Relative Date) is legacy — configure `DisplayDateDefault` with `defaultMode: relative` instead; the his configs and the comment system widget are moved. Inside a table row the click stays with the date (propagation stopped).
-   bf7486f: 🧩 Apps can provide field widgets as ESM bundles: a `fieldWidgetType` configuration document with a `source` (app, entry, export) registers an input or display widget that the web app loads at runtime and renders like a built-in widget, with the host's React, MUI and form hooks shared through an import map; the widget appears in the designer's chooser, and when the app is not available the field shows a notice and its default widget instead. The `herp-widget` SDK package carries the runtime contract, the build preset and an example.
-   451bcd6: 🏷️ The type chips in the command palette combine again: several types can be selected at once, and a selection of more than one type keeps the per-type mix so no single type fills the list.
-   81762bd: 🔤 A "contains" filter with regex options no longer fails with "options set in both $regex and $options": the options become the pattern's flags before the query reaches the database.
-   29e2e92: 🏷️ Every record now arrives with the label the API resolves from its entity's reference label template, so lists like "Latest Changes" show "date · calculation number" instead of guessing a field. A label that still falls back to a long field is cut at 160 characters.
    every schema carries a reference label template (`SchemaBase.setReferenceLabel`; content schemas take the entity's `defaultReferenceLabel`, a schema with a `label` field defaults to it) and the generic LabelService attaches `_label` in every resolver's single and list reads and to populated references; `getLabel` prefers it after an explicit `labelField` and takes a `maxLength` (160 default, -1 for all). herp-connect's `getLabel`/`labelize` read `_label` too and no longer fetch the entity template or populate on their own.

## 0.7.3

### Patch Changes

-   81d5eb7: ⚡ The view, menu and usage resolvers populate their items a few at a time instead of strictly one after another, and the menu list maps actions by hid instead of searching the list per menu.
-   3758ebe: 🧯 A content list request cannot ask for more than 500 records per page, and the api accepts request bodies up to 16 MiB so a large record save no longer fails with a bare 413.
-   5aabb4f: ⚡ The content schemas of all entities are populated side by side at boot instead of one entity after another, and registered in entity order.
-   297edb6: ⚡ A content list matches on stored fields before its backwards-reference `$lookup`s run and only the conditions on looked-up fields after them, so the lookups join the filtered set instead of the whole collection.
-   1399b6c: 🧮 Measure and percentage fields calculate expressions like the number field: 10+2 becomes 12 on leaving the field.
-   4ff989e: 🪪 A reference holding a value that is not a record id (a plain label, a stale token) fails as a validation error that names the field, the schema and the value, instead of a bare "input must be a 24 character hex string" server error.
-   95fbecf: ⚡ At runtime — no designer store, no pending change, no saved snapshot — a field display renders the embedded field as is instead of walking the designer hydration for every cell; table rows are memoised and resolve their entity keys through a map instead of scanning every entity field per cell.
-   fc54dca: 🔎 Identifiers typed without their separators (an article number without hyphens, say) are found by the search, and the command palette shows results for every matching type — with the hit count on each type chip — instead of one type crowding out the rest.
    🔁 Exact search attributes get a compact companion in the index; run a reindex so existing records pick it up.
-   91a74a3: 🧯 At most three thumbnail generations run at once process-wide; a gallery of uncached assets used to start one buffered render per asset in the same tick.
-   1641537: ⚡ The translation templating skips its regex passes for plain keys — it runs per label, per cell, per render, and almost every text carries no `{{…}}` at all.
-   17dbc7e: 🧹 New untranslated keys are collected and written once per language every two seconds instead of rewriting the whole untranslated catalog for every single key, which raced the previous unawaited write on the same file.
-   39f8f97: ⚡ The authenticated user is held for fifteen seconds per hid (concurrent requests share one load) and dropped on any write to users or roles, instead of being read and schema-built from the database on every request; an api-key socket verifies its signature once a minute instead of on every message.

## 0.7.2

### Patch Changes

-   ed3fd60: 🔗 "Used in" on assets and records lists references from specifications (dynamic document values) and from fields nested inside document fields; previously it said "No usages found" while deletion was still blocked. Usages you are not allowed to read are reported as a hidden remainder instead of vanishing.
-   ea23303: ⚡ `BaseCollection.values` returns the live values (typed readonly) instead of a deep clone on every access; `cloneValues()` stays the explicit copy. Every domain class already read its values without a clone — the plain BaseCollections that still cloned were the throwaway results of `Schema.build` and `SchemaStarter.build`, so every content build, every nested document validation and every Field construction copied its whole output once just to read it.
-   7824597: ✍️ Typing in a shared form over a slow connection no longer loses characters: what you typed in the last seconds, and the field you are in, outrank a late collaboration snapshot, and a resync can no longer switch that protection off for the rest of the session.
-   1149f92: 📅 Typing or deleting the year in date fields works again — the picker no longer snaps back to the old value while you type, a cleared date really clears the field, and a half-typed date is only stored once it is complete.
    🌍 The date input format and the date-time display format come from the translation strings `dateInputFormat` and `dateTimeFormat` (date-fns tokens, like `decimalSeparator`), so a language can use its own notation; the picker mask is derived from the input format. Unset keys keep `dd.MM.yyyy` / `dd.MM.yyyy HH:mm`.
-   3e2171e: ⚡ Document and block fields build their validation schema once per instance (per branch for blocks) and only re-stamp its path per call, instead of rebuilding it — every sub-field through getFieldInstance and Joi — on every validation of every read that arrived without a SchemaCache: single-record reads, reference resolution, deletes.
-   b7c4d8b: 🧾 Specifications and attributes on product and variant displays now show their real values — measures with unit symbol, references and files as the linked record or file tile — instead of `[object Object]` or raw ids, in the order the specification defines.
-   43cd3b3: ↕️ Reordering the fields of a record-authored specification by drag and drop is kept — the position is now stored explicitly on each entry instead of being read from the map's key order, which the collaboration sync could not carry, so the old order no longer snaps back.
-   7414b50: 🧹 Silence two dev-console warnings in input widgets: escape the number widget's HTML `pattern` for the `v` regex flag and pass the Autocomplete tag `key` to `<Chip>` explicitly instead of spreading it.
-   c98b198: ⚡ Calculation results in the command palette (⌘K) appear instantly — local sources such as the calculator and menu navigation no longer wait for the record search to answer.
-   5e67e01: 🔍 Search indexes are created at boot for every search-enabled entity (and again after an entity configuration changes). An entity that was just made search-enabled no longer breaks the federated content search for every other type until someone reindexes — a type without an index is simply left out of the query until its first reindex fills it.
-   58aca30: 🕒 Several quick saves of a record by the same person now collapse into one version instead of one entry per save; the surviving version keeps the snapshot of the last save and describes the whole edit.
    ⚙️ The version squash window is configurable per entity (`versionSquashWindowMinutes`, 0 keeps every save) and has a system default (`app.versions.squashWindowMinutes`, 10 minutes).

## 0.7.1

### Patch Changes

-   739b579: 🔐 The Admin and System menus are offered only to users holding the `System` read permission. Everyone else no longer lands on the Admin Overview, whose live tiles polled the core state, apps and workflow jobs every two minutes and surfaced a permission error each time.
-   739b579: 🔌 A request to an app that its container does not answer is logged with the app's name, the upstream, the path and the error code, and answered with the proxy's own status — instead of a bare "FastifyError" without any message.
-   739b579: 🧩 When an app answers a task start with an error status, the core reports the app's HTTP status and message instead of "no connection to app".
-   739b579: 🖼️ The preview of an asset whose file is missing from the blob store answers 404 like the blob route does, instead of failing with a server error and a "Blob not found" log entry on every render of the gallery.
-   9cb2043: ⚡ System log lines are appended asynchronously and in order instead of with a synchronous write that blocked the event loop on every logged error — including each routine 400/403 the REST error handler logs.
-   7c4024e: ⚡ Asset blob and preview downloads carry an `ETag` (the content-addressed key) with `Cache-Control: private, no-cache`, so an unchanged file answers 304 without a body. The blob route no longer opens the stream twice per request.
-   f5825e6: 🧹 Collaboration rooms opened over REST no longer live forever: REST callers leave the room after their request, a form room with no user for five minutes deletes itself, and a per-socket context room dies with its socket instead of with the whole namespace. Socket handlers test for a document with `hasDocument()` instead of cloning it on every message.
-   ff79471: ⚡ A content list runs its page query and its total count side by side instead of one after the other, and the rows of a populated page resolve their references ten at a time instead of strictly one row after another.
-   739b579: 🧩 Opening a root context (the first websocket connect of a session) no longer fails with "Cannot convert undefined or null to object" on an installation whose server config carries no `configurationValues` — the key is optional and defaults to an empty set.
-   739b579: 📅 A calendar-date field (`dateOnly`) accepts an ISO date-time and collapses it to its calendar day, so a filter or workflow value like `{{date(now-5y)}}` validates instead of failing with "is not a valid date (expected YYYY-MM-DD)". Timeline sources, display filters and workflows writing such fields work again.
-   739b579: 🧱 An entity whose content schema cannot be built at boot is reported as a system log message naming the entity and the cause (it used to be a console line only, surfacing later as "Schema … does not exist"). A search reindex or repair skips such an entity instead of aborting the whole run.
-   9a30839: ⚡ Event log entries are constructed instead of schema-built on every emit (each content write emits one carrying the full before/after documents), and the in-memory history now keeps the newest 100 events instead of the oldest.
-   850836a: ⚡ Resolving a field schema by type returns the static schema instead of deep-cloning a SchemaStarter with its whole Joi graph on every reference resolution of a field, and `partialSchema` copies the schema shallowly instead of deep-cloning a field tree it replaces anyway.
-   f916e19: ⚡ Typing in a form no longer re-renders every field: the field layer hands each field a stable path, the per-field layout registration runs once per path instead of every render, the error reporter effect has its dependencies, the change tracker copies only object values, and the per-container error badge subscribes to its own fields' error count instead of the whole field record.
-   e738523: ⚡ Menus and personas start loading as soon as the user is known, in parallel with the translations, instead of only after the translation gate has opened — one round-trip less on the way to the first view.
-   4be1947: ⚡ A reference field loads its option list when the picker opens (or a search term is typed) instead of the moment the form renders, so a form with many reference fields no longer fires one list request per field before the record itself has arrived. The selected value still displays through its own lookup.
-   739b579: 🔍 Reindex and repair of the search no longer abort with "timeout of 5000ms has exceeded": the core waits up to ten minutes for each Meilisearch task instead of the SDK's five seconds, so large collections index in one run.
-   3793010: ⏱️ Every REST response carries a `Server-Timing` header (auth, tenant, db, build, populate, permission, total) so a slow request can be attributed in the browser's network panel without a profiler. The accumulator travels through an AsyncLocalStorage, so instrumented spots need no request handle and run untimed outside a request.
-   5c590a8: ⚡ The default tenant is resolved once and held until a tenant is written, instead of re-verifying the cached id with a `countDocuments` on every request that carries no `X-Tenant` header. The content bus (`system/tenants` create/update/delete) and the install flow drop the cache.
-   c5a191c: ⚡ The free-text search probe of a content list fetches only the hids of the filtered set (a projection) instead of building and validating up to 1000 full records just to read their ids.
-   15315a4: ⚡ A table view asks the list request to populate its reference columns, and the reference display widget renders an already populated value without a lookup of its own — 50 rows with three reference columns were up to 150 extra requests after the list had arrived.
-   d0f9220: ⚡ Vocabulary terms, dynamic attribute definitions and the scoped filter schema keep their result for a short stale time instead of refetching on every widget mount — several widgets on one vocabulary in one form share one fetch, and the live content events still refresh them. The managed-app container poll pauses while the tab is in the background.

## 0.7.0

### Minor Changes

-   📦 **Bulk operations.** Select several records in a table, card list or kanban view and change them in one go: set, clear, append or prepend a value, add or remove items of a list field — with a preview of the resulting patch and live progress while it runs. Bulk delete removes the selection the same way.
    🙈 A view can hide the bulk-operation UI with the new disableBulkOperations setting; the dashboard views for latest changes and comments use it.
-   🧬 **Dynamic documents.** Two new field types work as a pair: a Dynamic Document Schema field defines a structure, and a Dynamic Document Values field builds values against a referenced schema — both can live in different entities. Schemas can inherit from and compose with each other, and values are indexed, filterable and offered as filter fields directly in views. A view can also pin a value so all records share one context.
    ✏️ **Editing dynamic documents.** Values get their own input and display widgets with per-attribute widget selection, drag-and-drop ordering and copy & paste. Values can be prefilled from a referenced record and stay live: a chain toggle per attribute shows where your value matches or deviates from the source, with click-to-restore.
    🤝 Dynamic document values sync in real-time collaboration like every other field.
    🛡️ Schema updates replace instead of merge so deletions persist; rename collisions can no longer destroy entries; invalid input no longer erases stored values; required is enforced on create only; the composite structure is sent completely; usage counting finds hids inside dynamic document values and the adapter refuses non-built filters.
-   🏷️ **Vocabulary field.** A new field type for controlled terms with an optional list of allowed terms. Terms are created inline from a tag-style widget, term writes are serialized per vocabulary, retired terms refuse re-adding with a clear message and failures show inline in the widget.
    📏 **Measure field.** Amount and unit as one composite value with a base-unit conversion, backed by the new units list; currencies work the same way for the currency dimension.
    🧮 **More field types and formats.** New date-only, percentage and phone fields, and string fields can enforce a url or email format.
    📋 **System lists.** Built-in lists for languages, countries, currencies, timezones and units feed enumeration fields, and an enumeration can restrict itself to a subset of a list's items.
    🪄 **Expression defaults.** A field default can be an expression over the data context and resolves when a record is created; unresolved defaults fall back to store mode. Serial fields with a context expression resolve two levels of references.
    🖼️ Every field can render with a fieldset border layout.
-   🔎 **Autocomplete on reference fields.** Reference and multiple-reference widgets search while you type instead of opening a list, and the reference view form needs one click less to pick or create a record.
    🎯 **Reference filters everywhere.** The filter configured on a reference field now applies in the picker of views and forms — resolved with the field's own position and appended to the selection view — and the reference filter option gets a proper filter widget. The list stays blocked while the filter cannot resolve.
    🔗 **Backwards references in create mode.** A backwards reference field prefills its defaults from the calling record's context and got a cleaner design when the host record is still being created.
-   🧭 **Tabs keep their own history.** The browser back button navigates back inside the active tab, "Save & go back" follows the same path, a newly saved record resolves its tab title, and split view navigation and tab focus behave reliably.
    ⚡ **Views load from a cache.** Views show cached data instantly and refresh in the background, updating in place when the refetch returns.
    🚧 The static home section is gone and unknown routes land on a not-found page.
-   🔀 **Convert node for workflows.** A new workflow node converts a measure between units of the same dimension.
    💬 Comments are published on the event bus, so workflows and other listeners can react to them.
    🔤 Filters gain a startsWith operator.
    🏢 The current tenant is available as a data context contract for expressions and pills.
    🧱 Context publishers survive a tenant or schema switch, client-owned context keys stay out of the shared document, and configuration errors report what is actually wrong.
    🗄️ Fields can ask the storage adapter for an index; unique fields get a partial unique index so optional unique fields no longer collide on missing values.

### Patch Changes

-   🔓 Content without tenant scoping is handled correctly in search and CRUD.
    👤 Uninstalling an app keeps its user and only revokes access, so a reinstall reuses the same user.
    🛠️ Form designer no longer tries to create a virtual `_hid` field, and slot placement keeps the slot order instead of remapping it randomly.
    🐛 Editing a record with an empty value whose default is an expression no longer fails with a server error, and validation errors point at the correct field.
    🧵 Every shared-document mutation runs through the patch queue and socket namespaces catch async rejections; schema preparation recurses into deeply nested schemas; REST updates share one preparation pass; translation spam in untranslated files is gone.
    🏢 Permission population never strips the injected system tenant reference, even without read rights on tenants.

## 0.6.7

### Patch Changes

-   fix missing asset permission to create new assets for User role on installation

## 0.6.6

### Patch Changes

-   -   🗑️ removes websocket logs

## 0.6.5

## 0.6.3

### Patch Changes

-   🕒 **The timeline shows what actually changed.** A change inside an embedded document or a list is now reported down to the single field it touched — `Positions → #1 → Amount: 10 → 11` — rendered with that field's own formatting, instead of printing the whole record into the feed. Entries recorded earlier benefit too.
-   ⚡ **Live updates stay connected when apps are installed.** An installed app's proxy could take over the core's realtime connection, which left clients retrying with "Server is not available"; core realtime and app interfaces now use separate channels.
-   🔐 **A tidier sign-in.** The login screen now matches the installer, with the herp wordmark above the card.
-   🔌 **Expose an app to the outside.** App developers declare the ports their app serves in its `manifest.yml`, and admins map each one to a host port from the app's management view — so services such as WebDAV file access can be reached directly instead of only through the core.
-   🎨 **Label a record once, everywhere it is referenced.** An entity can now carry a default reference label — an expression over its own fields, picked from the pill selector — and every reference to that type follows it, instead of configuring the label on each widget or living with the generic title/name guess.
-   🧩 **Data input per field.** A form can enable the expression pill picker for individual fields instead of all of them, and it now also reaches widgets that bring their own data input.
-   🔀 **Workflow designer saves dialog-button changes.** Toggling whether a button of an Ask-user-input node submits the form values no longer went unnoticed by the save gate, and removing a button no longer brought it back.
-   🔄 **Core self-update reaches the database again.** The update candidate is attached to the same Docker networks as the running core, so an update no longer fails on an isolated container.
-   🛠️ Fixed the deployment CLI commands and the documented deploy steps; added a type-check gate for the web app.
-   🧹 Split the apps module into per-concern files (container, install, registration, update) with their specs alongside.

## 0.6.2

### Patch Changes

-   🏠 A built-in Home dashboard greets you by name and shows the latest changes and latest comments side by side.
-   🏢 Installation now has a second step to set up the first tenant — organization name, timezone and base currency.

## 0.6.1

### Patch Changes

-   📡 Real-time updates now connect reliably behind HTTP/2 reverse proxies — the client prefers WebSocket, fixing a false "Server is not available" reconnect loop.

## 0.6.0

### Minor Changes

-   🔀 2c36524: This rewrites the complete workflow code of herp. A new designer in the admin area allows users to create tons of workflows easy with drag and drop. Apps can be installed and used in workflows. The new job area tells you each run of a workflow with all data processed. External runner handling the execution of jobs.
-   🔐 70ac9d6: Improves authentication to use refresh token and session cookie for storage.
-   🔑 07be6ce: Add API Key authentication for apps and other tools you want to connect to herp.
-   🖼️ Asset module. Content-addressed blob storage with a disk adapter, GC sweep and core-generated thumbnails; built-in Image and Document asset types; an upload/streaming API with cookie-based media auth for browser-native loads; per-AssetType version retention with autosave squashing. Admin gets an asset browser and AssetType CRUD; content gets asset field widgets, a viewer and reference-aware delete protection.
-   🧩 Data context and expressions. A new `herp-context` package with a context contract registry: scoped designer pickers that read a ConfigContext allowlist, host context published from `<Form>` and gated in visibility filters, per-user context value channels with deterministic naming, translate/count transform pills, user-mention pills (`@username` / `@all`) and arithmetic expressions evaluated inside number widgets.
-   🔄 The herp core updates itself like a service. It reads its own version from its `manifest.yml`, detects the container it runs in and the image it follows, and offers a review-and-apply update flow with a candidate boot that swaps the running core only after a successful start.
-   🎨 App-builder / designer overhaul. View and Table designer with per-column display-widget overrides, configurable defaultSort/defaultLimit and a table-only hideHeader. Layout designer gains visibility groups and per-placement conditions, wrapper elements for visual grouping, badge/message standalone elements and horizontal alignment on slot elements. A reusable single-field editor brings field data-migration decisions to the save gate, a scoped widget picker enables per-variant widget overrides, and a global modal stack with a path bar replaces the nested configurator chains. The Welcome page is replaced by an Admin Overview dashboard.
-   🗂️ Filtering and views. Predefined and user-saved filters with a saved-filter menu, reusable filter fields and always-appended default filters that carry context values, nested `$or`/`$and` logical operators, filtering by the synthetic `_hid` identity, and a new CardListView view type with a generic display chooser and shared pagination.
-   🧱 Migration engine. Shipped migrations run in order and exactly once, data migrations are separated from configuration with a two-layer version bump (squash config, preserve data migrations), operations report a `changeKind` instead of a boolean and announce each changed object while running, and finding the target state already in place counts as done rather than a failure.
-   🛡️ Content-permission aware configuration. Config reads, create/edit-form menus and timeline reads are gated on the underlying entity's content permission, and each record carries a per-record `_can`, rendering a read-only form when update is forbidden.
-   🔍 Full-text search across content, backed by Meilisearch with an in-memory fallback. Federated cross-type relevance for multi-type search, per-type permissions, exact-match fields (per-field typo-tolerance opt-out) and a global command palette (cmd+K). Content is indexed on change and on demand; drift repair, reindex and a scheduled weekly reset are available over REST and from a System dashboard card.
-   🔌 Managed apps platform. Install, update and uninstall apps from the admin area through a wizard that reviews and classifies everything an app delivers before it is applied. Apps are described declaratively by a `manifest.yml` and a `defineService` SDK entry, and ship their own configuration, versioned migrations, icon and per-version release notes. Includes the container-runtime abstraction, host bind-mounted app config, on-demand health probes, hourly update discovery, and candidate-based updates that swap the container only after a successful run. First apps: WebDAV file access, shipping and backup.
-   🕒 Record activity timeline, comments and notifications. A GitHub-style timeline aggregates versions, comments and plug-in entries per record with per-source permissions, cursor pagination (load older) and its own admin designer with live preview. New comment module with hierarchical permissions, @-mention typeahead in editors, and notifications with live delivery, mention enrichment, deep-links, native OS integration and retention.
-   📜 Content versioning and history. A full snapshot store with per-entity opt-out, light-history change tracking via an EventLog, and a read/reconstruction layer with hierarchical permissions — surfaced through generic versions and usages slot elements including previous-version download.

### Patch Changes

-   🐛 Numerous stability and correctness fixes across collaboration/sync (acknowledged-baseline reconciler, compute barrier for derived fields), the designers and modal stack, search indexing and reverse-reference invalidation, workflow execution, permissions and the REST layer.

## 0.5.1

### Patch Changes

-   15dbaad: 🚀 Add CI stuff to this repository
    🚤 Speed up testings
