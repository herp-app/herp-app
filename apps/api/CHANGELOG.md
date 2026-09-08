# api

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
