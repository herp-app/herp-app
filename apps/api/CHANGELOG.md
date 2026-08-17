# api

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
