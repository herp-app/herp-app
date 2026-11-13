# api

## 0.11.0

### Minor Changes

- 🧩 New field widgets for configurations: a field selector for one field and one for a list of fields of an entity. The list opens as autocomplete with checkboxes and chips and stays open while you pick.
  🤖 New user type `technical` for machines, like the api key holder of a shop server. It gets user tokens like a person but is not counted as a billable user.
  🔑 An administrator can issue an api key for another user: the form "Create an API Key" lets them pick the owner among people and technical users. The owner of other records stays locked.
- 🌐 An app can offer a public api through herp Cloud under its own prefix: `https://<slug>.cloud.herp.app/<prefix>/...` reaches the app's api. The app asks for it in its manifest, the operator grants it in the install or update review, and it answers only while the instance's entitlement names the app. Each prefix belongs to one installed app.
  🔧 The app management has a "Public API" dialog to move the prefix to another one or to take the public api away. Granting it again needs the next install or update review. An uninstall frees the prefix.
  🔒 A request that comes in under an app prefix reaches only that app's api, with the caller's own api key and permissions.
  🌐 The app proxy sets `x-forwarded-prefix` to `/<prefix>` for requests that came through the tunnel under the app prefix.
- 5afc606: 🎨 A vocabulary term can have a color: set it next to the label under Administration › Vocabularies (a hex color, primary, secondary or a MUI color like red). Setting it needs the same right as renaming a term. Terms without a color stay as they are.
  🏷️ New display widget "Tags" for a list of vocabulary values: the terms show as chips in one row, each in its term's color. The standard vocabulary display still shows plain text.
  🎨 Vocabulary terms carry an optional `color` (`IVocabularyTerm` in herp-types); `PATCH /vocabularies/:vocabulary/terms/:key` takes `color` (null removes it). A string field can now set `options.format: color`, which refuses on every write anything `isColorValue` (herp-types/utils) does not accept; the term color uses it. The web resolves a color with `resolveColorToHex` and `contrastText` from `utils/colorValue`, now also used by layout badges, and both only let known color values into a style.

### Patch Changes

- 🧱 Required fields inside a block alternative or an optional document no longer fail the save when that part is not there.
  🏷️ Permission labels and error messages show entity and bundle names again instead of a raw `{{t(...` tag.
  🖼️ The filter chips widget has a field frame with label, description and error like the other widgets.
  🧩 A widget configured on a list field is used now. Before, the list default replaced it.

## 0.10.0

### Minor Changes

- 6d05389: 🗂️ New special permission "Update content without recording a version" (`Special__content__skipVersion`, action update): its holder may save a record without adding a version to its history — meant for apps doing bookkeeping writes, such as a conversation's summary fields, not for edits a user should be able to trace. No role gets it on installation or by default; an app that needs it declares it in its manifest, or an administrator grants it in the role editor.
  🧾 `PUT /api/content/:bundle/:entity/:id?skipVersion=true` records no version for the write; without the special permission the update is refused with 403 before anything is written. The check lives in `ContentResolver.updateContent` (`requestedSkipVersion`); the workflow Update node's "Record no version" keeps working without the permission.
- 3932320: 🏢 App nodes run in the job's tenant: the core hands an app node the tenant its job runs in, so what the app reads and writes for that job — its templates, a mailbox, the records it stores — belongs to that tenant. Jobs of a scheduled-query trigger run in the tenant of the record that matched.
  🔁 An app node inside a loop gets its own idempotency key for every pass, so a later pass is no longer mistaken for a re-run of the first (one mail per record goes out per record).
- 514249e: 🪪 An app whose manifest asks for `actAsUser` may act as the user it works for, with that user's permissions, once the operator granted it in the install or update review: requests through the app proxy carry a two-minute user token, app node calls one that lasts the node's timeout plus a minute (at most an hour); the core accepts it only together with that app's own signature, a token passed on through another app never outlives the one it came with, and records written with it name the user.
  🛡️ An app acting as a user can neither manage identities nor administer the installation — except through workflows it starts, which run as the user: it keeps the user's data rights, an administrator's included, but users, roles, tenants, api keys and device sessions, apps, core updates, migrations, counters, herp Cloud and every configuration write (entities, bundles, forms, views, workflows, …) are refused.
  🔒 An app can no longer ship a workflow's `runAs`, in its configuration or in a migration: only the operator picks the user a workflow runs as.
  🔒 The app proxy no longer passes an app's own signature or a client-sent user token on to an app.
- 93f7c69: 🛡️ Stored files no longer run as herp. An html, svg or xml file — an uploaded asset, a file on a workflow task, an attachment a workflow kept from a mail — opened from its link or in the asset preview used to run its scripts with the rights of whoever opened it. Every stored file but a PDF is now served sandboxed: it shows, but runs nothing and loads nothing from elsewhere; it is read only as the one type it was stored with, and a stored type that is not exactly one (such as "text/plain, text/html") makes it a plain download. Browsers that kept a file from before fetch it once more. The asset preview shows a text file as plain text (an html file as its source; a CSV no longer turns into a download), and a picture or video the browser cannot draw leaves the download hint instead of a broken element.
  👁️ App widgets open files in herp's file viewer: `useOpenFile()({ blob, filename })` shows what the browser can draw (pictures, PDF, video, audio, text — text as plain text, so html never runs) in the modal assets open in, with a download button, and downloads any other type at once. Widget SDK 1.3.0.
- 356cda7: 🔗 New workflow node "Find references": it finds the records of one entity a text refers to — by a value that equals a field (e.g. the sender address), by what a pattern finds in the text (e.g. an inquiry number, written as stored with a format like `A-$1`), or by full text (e.g. the sender's name, every word must match). Each rule has a weight, rules that hit the same record add up, and the node says `found` (exactly one record reaches the threshold, with its hid), `ambiguous` or `none` — an If node on the status decides what to write. A rule on a field the entity does not have fails when the workflow is saved, naming the fields there are.
  🔍 `ContentResolver.search` takes `searchOn` (match the text only in these fields; fields the viewer cannot read are left out), `matchAllWords`, `minScore` and `withScore` (hits carry `_score`, 0–1); an exact identifier field also matches its compact form. The search without a search server (tests) now finds free text in every field, word by word. `FilterSchema.isKnownPath` tells whether a filter would keep a condition on a path.
- 4073f43: 🔗 A link field can point to records of any entity: a "Reference multiple" field that lists no entities takes a record of any entity, and a list of them links one record to many records of different entities (the add-field dialog offers "Link to a record" and "Links to records", the field editor narrows the entities under "Linkable entities" — emptied again, any entity). Such links now work everywhere a reference does: filters, timelines (a source can list the records linking the shown one through such a list), "Used in", the delete guard and the search reindex; `index: true` indexes them, also on a list. They show the linked record's label with its entity, and the picker searches records of all entities by name. A link to an entity that no longer exists reads as its hid instead of failing the whole page, and narrowing the entities later keeps the records that link others readable.
  🧩 Field definition updates replace arrays (`references`, `units`, `allowedTerms` …) instead of merging them index by index, so a list can shrink or be cleared. `useContentById` merges a caller's `meta` with its context header.
- 6575464: 🗂️ New view type "List and detail": a list of records, each drawn by a display, with the record a click opens beside it — the list stays, the divider can be dragged and its width is remembered per view. What the pane shows is the view's detail action (a menu with a display or an edit form, saved with the normal Save button), else the entity's default display. The open record is part of the address (`<view path>/<hid>`), so a copied link or a reload opens list and record again; new records of the entity appear in the list by themselves. The filter bar of every view wraps in a narrow column instead of overflowing it.
  🧩 `TAB_SET_CONTENT_ID` and `useTabRecord()` set the record of a tab's current entry without navigating; `EmbeddedSection` renders a display or form section inside another page (no breadcrumb, no "Save & Back", its own header actions).
- fc1a562: 📋 Three new workflow nodes under "Data → Lists": "New list" builds a list from values and pills, "Add to list" adds items at the end, the start or an index — or replaces the item at an index — and "Remove from list" removes items by value (every occurrence) or the item at an index. With "Without duplicates" Add to list merges two lists: items already in the list and repeats among the new ones are skipped, and a hid counts as the same item as the record it names. Empty items (e.g. a pill that found nothing) are left out unless switched off; each node hands on the new list and its count, and an Update node takes the whole list from one pill. The node picker shows such groups as collapsible headings inside their group.
  🧩 Node types can name a palette `subGroup` (INodeTypeMeta / INodeTypeDescriptor).

### Patch Changes

- 2f8df4c: 📎 The workflow node "Add asset" can put files into an asset field inside a document or a dynamic document field: name the path in "Target field", e.g. `specificationValues.produktionsdateien` — the other values of that block stay as they are. A target field that does not exist, is not an asset field, or is named by the field's name instead of the record's key now fails the node with what is there (and the key to write), before any file is stored. Before, such a node reported success while the core dropped the value, and the assets it had stored were attached nowhere.
- e2cda05: 🧩 App widgets stay after an app update. Before, the check that runs before an app update or "Reapply configuration" removed the app's widget types again, and herp showed the plain text widget instead (mails lost their paragraphs) until the next restart. When a field's widget type is unknown, herp now says it above the field, and it asks again after 30 seconds instead of keeping the answer for the whole session.
- bc9303f: 🗑️ Backwards reference lists and their counts no longer include deleted records: a deleted record leaves the list of the record it pointed to (e.g. a deleted position no longer appears under its document or counts towards it), on a list and on a single record alike.
- 551cbd6: 📎 An asset field must name its asset type. Creating one without it, or installing an app that ships one, is refused with the setting named, also for an asset entry in a record's attribute schema (that message used to read "undefined for field …"). Before, such a field loaded and, as the item of a multiple field, left its entity without a content schema: every read of it failed with "Schema … does not exist". An asset field in a yml without `assetType` is now left out at startup and named in the system log — give it its asset type.
  🧾 Configuration problems reach the system log with their cause, not only the console: a field that does not validate is left out under its name, and so is a multiple or document field built from it — the API still starts, where before it stopped with "the loading order is wrong". A content schema that does not build after a configuration reload (an app installation, a reload from the admin) is logged as it already was at startup; an entity that had a schema keeps it, and the log says so.
- 35a9e13: 🧰 a bulk edit takes only the fields and operations the bulk form offers. other paths answer 400, also `__proto__` or a keyValue.
  🗑️ a create or update that changes `deleted` needs the right to delete the record. sending back the read value still works, and filters on `deleted` too.
- 1ead2bb: 🏷️ an optional enumeration that a save leaves out keeps its value now. before, a delete, a kanban move, a bulk edit or a workflow update erased it.
  🔢 lists keep their `0` and `false` items now.
  🗝️ a null on a required keyValue answers 400 like on every required field, and the record stays editable. a keyValue or dynamic document with an entry named `hasOwnProperty` can be saved again.
  🔒 a secret as items of a keyValue or a list answers 400 instead of storing nothing. errors of a list do not show its values anymore.
  🧩 deleting or moving a layout slot does not give its settings to the next slot.
- bbc447e: 🧷 A workflow node's output that a schema setting shapes offers that schema's fields as pills — the AI Prompt node's `result.summary`, for example.
- e8633a7: 🧩 Every workflow node's `schema` setting opens the field designer in the node sidebar, not only Ask user's form and the Scan trigger's payload — an app node's output schema is designed like a form, without prefill or QR code.
  ✍️ A workflow node's inputs show the widget their field names, as the settings already did — an app node's prompt input gets a multi-line editor whose pills keep line breaks.
- 98bff72: 🔗 a record that is referenced on several places is now expanded on every place, not only on the first one. fixes the header button of a view showing "This menu link does not have a valid component linked".
  🛡️ populate only follows reference and asset fields and checks the read rights of every populated record, also in lists, keyValues, backwards fields and assets.
  🔒 fields marked as `sensitive` are removed also below keyValues and lists. filters on them answer 400 and sorts on them are ignored.
  📏 `populateLevel` is limited to 5 and `populate` to 32 paths. expanding the same record again is limited per read.
  🗝️ keyValue fields with number like keys, with keys like `toString` and keyValues in lists or in keyValues can be saved now.
- 7cd8529: 🩹 A selection field (enumeration) keeps its value when a record is changed without it. A write that named only some fields — a workflow's update node, an app storing one value, a bulk change — cleared every optional selection field it left out, and one with a default fell back to that default (a status or a direction lost on the way). Only an explicit empty value clears it now, as the form does. Values already lost are not restored: check selection fields that workflows or apps update.
- 550a01d: 🔒 A secret field can be placed in a form or a display, in the form designer and by an app install.
- b979402: 🧷 The actions of a display now also show on every timeline entry the display draws, and act on that entry's own record — e.g. "Reply" on a mail in a customer's timeline starts the reply for that mail, not for the customer. A workflow action receives the entry's record as `contentId`, and a create form's prefill (`{{contentId}}`, `contentValues`) is taken from the entry too. Up to two actions sit as small buttons in the entry's header, more behind a "⋮" menu; workflow actions the user may not run are left out, so the "⋮" menu only appears when it holds something. The description of the display's "Actions" field says so.
  🧩 `useResolvedMenus(actions)` (`components/menus/useResolvedMenus.ts`) turns a config's menu references — populated menus or hids — into the menus to render; the timeline's own actions and its entries' actions both use it. `useVisibleMenus(menus, recordHid)` (`components/menus/useVisibleMenus.ts`) leaves out workflow arms whose trigger metadata is refused (403), for placements that lay entries out by count; `workflowTriggerInfoPath` and `isForbiddenError` are exported from `useWorkflowMenuTrigger`.
- Updated dependencies [58b3e4b]
    - herp-expressions@0.1.0
    - herp-types@0.0.2

## 0.9.0

### Minor Changes

- 66d4081: 📷 Photo and scan tasks on the phone: a "Capture photo" task opens the camera (and, when allowed, the photo library) and uploads each photo right away. A "Scan document" task opens the document scanner, which finds the paper's edges and straightens the pages; the phone turns them into one PDF and shows its first page. The task's button is enabled once its minimum of files is uploaded.
  🗂️ The task dialog on the desktop and the task page on the phone show the files of such a task with previews: add them by clicking or dropping, remove them, then send the task.
  📷 New workflow nodes "Capture photo" (minimum and maximum of photos, size per photo, longest edge, photo library on or off) and "Scan document" (one PDF; each page keeps the scan's proportions with A4's long side, near-A4 pages become exactly A4). The files park at the task until the workflow has ended: store them with Add asset, which runs under the job's identity.
  📎 Add asset takes a list of files, e.g. the photos of Capture photo: each becomes its own asset, all are attached in one write, and the new output `assetHids` lists them. A file parked at a task is only read inside the run that owns the task.
  🔒 Workflow tasks are written optimistically: a write lands only on the revision it read, so concurrent writes, also on several API instances, never overwrite each other.
  🧩 Task file routes `POST /api/workflows/tasks/:id/files`, `DELETE …/files/:fileId` and `GET …/files/:fileId` (assignees only; the GET also takes the media cookie), the `taskFile` file reference, `fileIntake` and `files` on the task wire, `ContentService.update(…, { expect })` with a 409 `WriteConflictError`, blob GC reference collectors (`BlobService.registerReferenceCollector`) and the shared `UploadTile`. The phone app sends byte-source upload parts because expo/fetch refuses `{ uri }` FormData parts, and needs a native build for expo-image-picker, expo-image-manipulator and the document scanner plugin.
- ab5e080: ☁️ Cloud Connect pairs the instance with herp Cloud. The System dashboard has a Cloud Connect card showing the pairing state, the instance address, the tunnel and the entitlement status. Roles holding the new `System__cloud: manage` pair, reconnect and disconnect there; `System__cloud: read` only shows the card.
  ☁️ A paired instance keeps one outbound connection to herp Cloud's relay and is reachable at `<slug>.cloud.herp.app`. Only the routes on the core's tunnel allowlist answer there, each with the caller's own token and permissions. Every tunnelled request is written to the tunnel audit log. An api key is usable through the tunnel only after an administrator sets its new `cloudAccess` flag.
  🔑 The instance's identity key is stored at `cloud.keyPath` (default `keys/cloud/instance.pem`). Mount that folder as its own volume, outside the backups, so that the identity survives an update and is never copied with a backup.
  ☁️ Cloud Connect foundations: cloud settings, instance identity and tokens, the cloud anchor with herp Cloud's signing key and a clock check, the cloud-api client, entitlement verification, the envelope pipeline (allowlist, bearer bridge, guard, limits) and the tunnel socket with heartbeats and jittered reconnects; the tunnel refuses to dial while socket debug logging is on.
- 7a7c225: 🔢 Order, inquiry and calculation numbers follow ISO calendar weeks (Monday to Sunday): from 28 Dec 2026 to 3 Jan 2027 they carry week 53 of 2026 instead of repeating the numbers of early January 2026.
  🗂️ Opening a list no longer hands out serial numbers or kanban weights to records stored without one, so a card keeps its place and no number is skipped.
  🔢 The counters behind `{{index(…)}}` (order numbers, SKUs, kanban weights) live in the database (`_herp_counters`) and travel with every database backup and dump. On the first boot the core imports `configurations/indexes.yml` without lowering any value and renames it to `indexes.yml.imported`; the file is no longer read.
  ⚙️ Counter settings are configuration: `<bundle>/counters/<name>.counter.yml` (`type: counter`) with `period` (day, week, month or year, after which the counter starts again at 1 — replacing the reset cron of indexes.yml), `start` and `kind: weight`. Only counters with settings need a file. After the update check the system log: a counter whose former reset has no counter file yet is listed there, and it keeps counting until it gets one.
  📅 `{{date(…)}}` formats with ISO weeks: `ww` is the ISO week and `YY` its week-numbering year, so serial formats use `{{date(YY)}}{{date(ww)}}` (`yy` is the calendar year and repeats a week number at the year boundary).
  🔢 The System dashboard lists the counters, sets a counter's value and renumbers a weight counter (`kind: weight`) densely from 1 in its current order. A create that fails gives its number back when nobody drew one since; a number that is already taken is drawn again, up to three times, and logged.
  ↩️ Before rolling back below 0.9.0, run `pnpm --filter api export-counters` (in the image: `node build/cli/exportCounters.js`); it writes indexes.yml back, without which an older core starts every counter at 0.
  🧩 A migration with `onDemand: true` never runs at boot; `POST /api/system/migrations/<mid>/run` runs it, as often as needed.
  🗂️ Storage indexes are named by herp (`herp_<field>`, `herp_list_default`) and reconciled at boot and on entity changes: an index no longer configured is dropped (an index an operator made is kept), and a build that fails, e.g. on duplicates under a new unique flag, is reported in the system log and keeps the previous index. Every content collection gets a list index (tenant, newest first). Entities with search enabled drop their Mongo full-text index; a `$text` filter on them finds nothing and logs a warning — search through `q`. Lists of entities with backwards references cut the page before joining them.
  🧹 `IndexProvider`/`IndexService` and herp-expressions' `indexResolver` are gone: generated values draw their counter numbers in `Schema.prepare` with `allocateCounters` (write paths only), and `databaseScript` modules receive `helpers.counters` as their third argument.
- ab5e080: 🧾 Lists whose filter uses a context value such as the signed-in user (e.g. "My inquiries") wait for that value instead of failing right after a restart. If a value is not available on a page, the list says so instead of showing unfiltered entries. The signed-in user also stays known for the whole session; before, the app could lose it right at start-up until the next reload.
  ✏️ Form defaults fill only an empty field: an explicitly empty value stays empty, `false` and `0` are real defaults, and a checkbox is only pre-ticked by a `true` default.
  👥 The same user on two devices in one live form: the typed text reaches the other device, a disconnect no longer cuts off the user's other device, and a second device joining no longer resets the first.
  🌐 Error messages from the server are translated in the workflow menu button's tooltip, the same as in the message bar.
  🔄 An open display, and a form opened afterwards, shows a change to its record right away again, e.g. a photo a workflow stored. Before, it appeared only after reloading the page.
  ⚠️ A filter with an empty list (`$in: []`) now matches nothing, on ids and on every other field, in database queries and in configuration lists. Before, it matched everything.
  🧱 A taken unique value answers 409 and names the field, instead of 500. Updating or deleting a missing record answers 404, like reading one.
  🔗 A list reference whose target was deleted no longer hangs the read: the target populates as empty, and the stored reference stays.
  📑 Paging over equal sort values is stable: every sort breaks ties by id.
  🔎 A content write that skips its version is still indexed for search.
  🧩 A field's default input and display widget must be a real FieldWidget id. A value like `FieldWidget_<hex>` used to pass the check.
  🏷️ A record's label falls back to the entity's default-label rule when the entity has no `defaultLabel`.
  🧹 All hid handling lives in herp-types' `hid/` module (pattern, type, hex, content type build and parse, `getHid`). api and web use it instead of local regexes and `split('__')` copies, and web hids are stringified with `getHid`. randomUuid has a fallback when `crypto` is missing. Source folders named `configuration` under apps/api/src are no longer git-ignored.
- ab5e080: 📱 "Connect phone" in the user menu pairs the herp phone app: after your password you get a one-time QR code with a countdown, and the menu shows when the phone is connected. The app's home screen shows the workflow cards you may start and opens their tasks, with a scanner for codes.
  📋 A task opens in the tab that started its workflow, a display task opens in the task dialog, and the first field of a task gets the focus, so a hand scanner can type right away.
  📱 New workflow nodes for the phone and for scanners: the Mobile trigger (a card on the phone's home screen; its weight orders the cards), Show information, Code scan and the Scan trigger. Ask user opens per device. A role sees a mobile card only with `execute` on that workflow or on its trigger key. The designer builds QR codes for scan triggers.
  🔐 Phones sign in with a one-time pairing token. Their refresh and logout use a header only, and a revoked device is cut off on every path, including media and embedded widgets.
  📱 The Expo phone app is a pnpm island in apps/mobile with its own CI job. The phone WebView loads the mobile entry /mobile.html through a hardened page bridge with a session nonce. Token refresh is single-flight with one retry per 401, sockets re-authenticate and reconnect after a server disconnect, and queued emits keep their arguments.
- ab5e080: 🛡️ Permission grants match whole schema segments. A grant covers its own schema and everything below it (`Content__ordermanagement` still covers all of that bundle's entities) but no longer a schema whose name merely starts with it. These coverages end: `Content__ordermanagement__calculation` → `…__calculationResult`, `Asset` → `AssetType`, `Form` → `FormCollaboration`, `Layout` → `LayoutEmbedded`, `FieldWidget` → `FieldWidgetType`, `Field` → the createdBy/createdAt override (`Special__content__createdFields`), and a bundle → another bundle with the same prefix (`Content__his` → `Content__hisGeneral`). Before updating, check which roles relied on such coverage and give them an explicit entry. The role editor shows the new coverage.
  🛡️ An entity's structure (`/entities`) and a timeline's configuration are only readable with read, create or update on that entity's content. `Entity: read` alone no longer shows every entity's fields. A user who may create but not read a record still gets its form. Widgets that load the structure of a referenced entity the user may not read stay quiet: no message in the bar, no retries, and they show the plain value or the field label.
  🕰️ A timeline, its feed and its preview are only served to users who may read the content of the timeline's target entity.
  🔎 A reference field that receives a record id of another type writes a warning to the system log (category data), once per field and type, instead of silently rewriting it. A later release refuses such values. Check the system log after the update and fix the configuration or the writer it names.
  🔄 Changing an app's role permissions, revoking an app, or replacing its icon or avatar takes effect on the next request, and a configuration reload makes every content schema use the reloaded definitions. Before, the Resolver cache could keep the old state until a restart.
  🔄 The Resolver no longer writes back a record it read before an invalidate or a cache clear (generation guard). `grantSchemaCovers` in herp-types is the single place where grant matching happens, shared by the PermissionChecker, the security review and the role editor.
- ab5e080: 🧬 New workflow node "Clone data": it copies a record of the bound entity without its identity and audit fields, gives embedded sub-records new ids, keeps the tenant and plain references, and changes the copy through "Set fields" and "Clear fields". Wire its output into a Create node to save the copy. It reads with the job's permissions and fails with the reason, like every other node.
  🧯 A run that left records behind blocks its once-per-record trigger for that record until an administrator resolves it. This covers a failed undo, and a run cancelled or crashed after it created records. Starting such a workflow again answers "A previous run for this record left records behind that were not undone…". Check the records the trace lists, then use "Resolve" in the workflow designer's Runs or Trace view. This needs `update` on the workflow. Runs without leftovers can be retried as before.
  🧰 A workflow job ends consistently even when its state cannot be stored, for example when it grows beyond the database's 16 MB document limit: it is undone, marked failed with the reason and written to the system log, instead of being left half done. Debug copies, decision inputs and node log messages are budgeted (64 KB per copy, 4 MB per job) and trimmed with a marker, so debug mode no longer makes large jobs fail. Undo data is stored separately and is never trimmed.
  🧰 The Create node keeps only `{ _hid, tenant }` as its undo data. Trace copies can no longer fail a run. The live job projection carries `compensationIncomplete`, `leftovers` and the resolve fields.
- b36a83d: 🗂️ Saving in a designer or installing an app no longer writes a migration file for changes that consist only of `ensure*` operations. The config ymls already contain that state. Migrations that change data (`rename*`, `setDefault`, `remove*`, scripts) are still written and tracked. To get the ensure files back, e.g. while developing an app, set `configurationManagement.writeEnsureMigrations: true` in `config.<env>.json` or `configurationManagement__writeEnsureMigrations=true` in the environment.

### Patch Changes

- 9015860: ⚙️ A migration run on demand (`POST /api/system/migrations/:mid/run`) imports the script as it is on disk; before, a script the process had already run (at boot or on an earlier call) executed its cached copy.

## 0.8.6

### Patch Changes

- 8427cb1: 📦 The hourly app update check asks the registry anonymously for the image's digest before it pulls, so an unchanged image is no longer downloaded and Docker Hub's pull limit stays free. A registry that cannot be reached is reported once in the system log and the check pulls as before; a registry that refuses the question, no longer has the image or is rate-limiting is reported once and nothing is pulled. A registry with a private certificate authority needs `NODE_EXTRA_CA_CERTS` on the api container (see deploy/README.md).
- e57a318: 🔐 Regenerate the api keys of administrators and integrations after this update. Before 0.8.6 every user with the default role could read other users' api-key secrets, so treat existing keys as exposed. Back up the main database and the versions store before updating: core migration 0001 redacts password hashes, api-key secrets and refresh-token digests in the change history and its snapshots, and this cannot be undone. Who changed what and when is kept, and a credential change shows as a redacted entry.
  🔐 Credentials are never handed out again, to administrators neither: password hashes, api-key secrets and refresh-token digests are gone from lists, single reads, populated references, `/api/users/info`, content events, the change history, bulk previews, search documents, live-form presence and timeline plug-ins. Nobody can filter or sort by them, and the filter form no longer offers them.
  🔑 A new api key shows its secret exactly once, in a dialog right after it is created; copy it there, it cannot be shown again. The secret is generated by the server (32 characters, from a cryptographic random source), a secret sent along is ignored, and the key's edit form shows it as hidden. Secrets of existing keys can no longer be displayed.
  🔐 Installed apps no longer receive the signed-in user's credentials: the app proxy drops the login cookies and a bearer token before it forwards a request to an app (its own cookies and other authorization schemes such as Basic pass), so an app learns who calls from `x-herp-caller` only. Before, every app received the user's refresh cookie and could act as that user for as long as the login lasted. The short-lived app token of a widget (`POST /api/apps/:appName/embedded-token`) now authenticates that app's api only: core routes and sockets refuse it.
  🔑 Everyone manages only their own api keys and device sessions. An administrator issues a key for another user by sending `createdBy` in `POST /api/content/system/userApiKeys`; the secret is shown once and the issuance is written to the system log. Device sessions are no longer created or edited through the content api; the owner or an administrator may delete one.
  👤 The profile page edits your name, password, language and avatar, and shows your email and username read-only: only an administrator changes them.
  ✏️ A field you may read but not change on a record (your role denies updating it, or it is one of your own user record's fields outside the profile) is shown read-only in the form instead of being dropped silently on save.
  ✏️ Every input field follows one rule: a configured `options.disabled` makes a field read-only in edit and create forms, and a write-once (`protected`) field is read-only when a saved record is edited, while a create form still sets it; search forms are unchanged. A read-only document, block or list makes every field inside it read-only and drops its add, remove and pick controls; a record opened from such a field for editing is not affected. Before, the edit lock of `protected` never applied (the server kept the stored value and dropped the change), most widgets ignored `options.disabled`, and date and user fields locked a protected value on create too. In the field editor's display mode, label and description are now read-only as intended.
  🛡️ Users, roles and tenants are written by administrators, or by roles granted the new delegable permission `System__identity: manage` explicitly, which no role receives automatically. A broader grant such as `System: all` or `System: manage` does not include it; grant it on its own where identity management is intended (the security review lists roles with such broader grants). Other users' roles and the permissions of roles are hidden from everyone else, in reads, in the change history (a change to them shows as a hidden entry) and in reconstructed versions; a filter on them answers 400 "You cannot filter by …", and a sort on them is ignored. Bulk operations on these entities and on api keys and device sessions are refused for everyone else.
  👤 Roles can grant the new actions Read own, Update own and Delete own (`readOwn`, `updateOwn`, `deleteOwn`) on content: each acts like read, update or delete on the records the user owns (on Users their own user record, elsewhere the records they created) and on no other record, in lists, search, single reads, bulk previews, live forms, comments and content events alike. A record filter on an allowed entry now narrows lists and search the same way; before, the records outside it came back as empty entries. A filtered deny of the same role narrows an own grant or a record filter, whichever entry the role lists first. An update without the createdBy/createdAt override no longer changes a record's `createdBy` or `createdAt`, so nobody hands a record over or takes one, and bulk operations refuse the system fields (`createdBy`, `createdAt`, `updatedBy`, `updatedAt`, `tenant`, `deleted`). A new installation's User role reads every user but updates only the user's own profile and creates and deletes no user, so a role that manages users through `System__identity: manage` also needs its own grant on Users there (e.g. `Content__system__users: all`). Existing installations keep their roles: grant the actions in the role editor, e.g. give the User role "Update own" on Users where it no longer holds `Content: all`, so that everyone can edit their profile. Search finds the records a user created after the reindex this update asks for; a search type whose role filter names an attribute its index cannot filter by finds nothing and says so in the system log.
  💬 The comments of a record exist only for users who may read the record: the `Comment` permissions still decide whether comments are offered at all, and a role that should read or write comments of a type now also needs read on its content.
  🛡️ A `Special` permission now counts only for its own flag and its own actions, and a denied administrator grant no longer makes a role administrator. A role holding the createdBy/createdAt override in the Special form needs the update action ticked to replay `updatedBy`/`updatedAt` on updates.
  🛡️ Populated items of list reference fields (such as a user's roles) are permission-checked like single references: an item the role cannot read comes back as its bare hid. Populated reference items in a write payload need only read rights on their type. A populated user, role, api key, device session or tenant sent in a payload or filter is never taken for the stored record anymore.
  📡 The `/events` socket delivers only to signed-in users and keeps working after a token refresh; a content event reaches only users who may read the record's type (`Content__<bundle>__<entity>: read`) and no longer carries the before/after documents. The live log (`/system-log-messages` socket and `GET /api/system-log-messages`) requires `System: read`. Sockets accept only an access token, checked like a REST request: a refresh token no longer signs a socket in, neither at the handshake nor as a later token update. Sockets signed with an api key are re-verified every minute and end once the key is revoked. A change of an api key or a device session is announced only to its owner and to administrators, and workflow messages, navigations and task signals reach only the users and role members they are addressed to (before, every client received them and filtered them itself).
  📝 Live forms of users, roles, tenants, api keys and device sessions are shared only between users privileged for them; anyone else works in a room of their own (their own tabs, nobody else's), which is neither listed nor announced.
  🗂️ Moving a kanban card checks the card belongs to the view's entity and applies the full update permission of the record. The move now also reaches content-event workflows, the search index and the caches like any other update.
  🔎 Search documents no longer contain credentials, inlined users' roles or roles' permissions. Reindex the search-enabled entities after the update to clear documents written before it. Until then, and from then on, a search does not highlight, facet or sort by a value the searching user cannot read.
  🕰️ Timeline plug-in entries follow the read rules of their records: a field the role denies is left out, a record the role's filter excludes is not shown, and other users' api keys and device sessions appear for administrators only.
  🕰️ The change history follows the record: the version list, a reconstructed version and the timeline of a record show nothing to a role that may not read the record (its type, the role's record filter, another user's api key or device session), and a change to a field the role may not read shows as a hidden entry. The `Version` permissions are still needed to see a history at all; a role that should read the history of a type now also needs read on its content.
  🧾 On its first normal boot after an update from below 0.8.6, the core writes one "Security review after the update" message to the system log. It lists administrator roles, roles with Special or deny entries, roles whose identity-write grants no longer apply, roles that manage identity (and can therefore give themselves any role), roles with a broader System grant that no longer includes identity management, create-only createdBy overrides and roles that could read api-key secrets.
  🔐 A field definition can carry `sensitive: true`: its value may be written but is never read back. The boot refuses to start when the core's own credential fields lose the flag.
  📋 `GET /api/system-log-messages` answers `{ data, length }` like the other list endpoints.
  ✏️ A single content read (`GET /api/content/:bundle/:entity/:id`) lists in `_can.readOnlyFields` the fields the caller may read but whose change an update would drop; the generic content form renders them disabled.
  🎲 `generate()` in expressions draws from Web Crypto with rejection sampling instead of `Math.random`.
  ⚙️ Running a migration on demand drops the role and user caches afterwards.
  📋 `GET /api/formsCollaboration/:bundleName/:entityName` answers `{ data, length }` like the other list endpoints; herp-connect's `joinExisting` reads the new shape, so rebuild apps that use it.
  ✏️ The form layer passes `updating` to input widgets (it is `true` while a saved record is edited), and a field inside a read-only container arrives with `options.disabled` set; widgets decide read-only state with `isFieldInputDisabled`. The DataInput editor takes no input while its field is disabled.
  🧩 `User.getRoles()` loads the roles once per user instance: calls that arrived while the roles loaded used to add them again, so a user's role list kept growing and every permission check slowed down.
  🧪 The web type-check gate covers `.tsx` files too (191 components were never checked), and pull requests run `pnpm run type-check` (`turbo run type-check`, after building the workspace packages).

## 0.8.5

### Patch Changes

- 9ac222b: ⚙️ A migration can be run on demand by its `_mid` through `POST /api/system/migrations/:mid/run`, gated like a restart: the core executes it from disk right away, records it as applied on success and returns a failure instead of recording it, so an operator sequence that owns the order — a nightly rebuild running its data migrations only after an external sync — no longer needs a second boot, and a failed on-demand run never turns into a boot-killing retry.
- 9ac222b: 🔐 The role form edits permissions in a matrix instead of a free-typed list: every permission the system registers as a row, grouped by schema (`Content › masterdata › products`, with the bundle and root levels as rows of their own), the actions as columns. A click cycles grant → deny → clear, a broader grant shows as inherited, filter lines hold grants for matching records only, and search, group filter and "granted first" keep long installations readable. The catalogue comes from the new `GET /api/permissions`; workflows register their execute chain (all workflows, a bundle, a workflow, a trigger key) so it can be granted there.

    🐛 A role holding `execute` on a workflow without `read` lost the workflow from its menus, and the trigger button navigated nowhere on click. The menu now carries the workflow as a bare hid (the button asks the api itself, gated by execute), and a menu whose workflow is missing shows a locked button with the reason instead of a dead one; a trigger whose metadata is still loading or failed shows that too.

    🔐 A bare reference hid needs no read rights on the referenced type anymore — an order names its customer to a role without customer rights, a populated customer still needs them. Relations a role must not see are hidden with a field deny on the document that holds them.

## 0.8.4

### Patch Changes

- 🧯 A failed app node names the reason the app gave ("Gotenberg is not reachable") instead of only its status code, so a job error says what to fix.
- 🪟 An ask-user node chooses how wide its dialog opens — small, medium, large or full width, each still yielding to a smaller screen — so a form with wide content stops scrolling sideways.
- def7b59: 🔐 An app's consent digest no longer depends on the order the package's keys arrive in, so an app installed from its own endpoint and deployed as a managed container verifies against its image instead of being refused with "does not hash to the recorded consent". A consent recorded under the previous digest no longer verifies: install or update the app once through the UI, which records the current one.
- 🔤 The machine-name widget can be told which field it derives from (`sourceField`, `label` as before), so an entity that names its readable title differently fills its key field too.
- 📎 A workflow can file a produced document: the new Add-asset node stores a file as an asset and attaches it to a record's field, taking an app node's file reference, an inline payload or an existing asset — and an app hands its document over without the bytes travelling through the persisted job context.
- 📎 `app.file()` parks a produced file and returns the reference a node publishes, so the core's Add-asset node fetches the bytes and the app needs no asset permissions of its own.
- 🏢 Reads can name a tenant (`X-Tenant`), cache key included, so an app acting for a job looks up that job's records instead of the default tenant's.
- 🧰 A new "Setup" persona holds what admins set up — document templates, stationery, carriers, AI tasks — with its own menu and dashboard, so apps dock their configuration areas there and the Administration menu stays about running the installation.
- 🕰️ The update node can write without recording a version, so totals and texts a workflow writes back stay out of a record's history while triggers, clients and search still see the change.

## 0.8.3

### Patch Changes

- 12ad70c: 👤 A workflow's app node forwards the job's user (its runAs, else the one who triggered it) to the app under `x-herp-caller`, and the app SDK hands it to the node's execute handler as `request.caller` — so what an app stores in a workflow run can name that user as its author instead of the app.
- 14b0107: 👤 The app proxy forwards the authenticated user to the app under the `x-herp-caller` header (`APP_CALLER_HEADER` / `callerOf` in `herp-types/utils`), dropping whatever a client claimed under that name, so an app can act in the user's name — a calculation result names the user who asked for it as its author instead of the app.
- 99284c0: 👤 A caller holding the createdFields override keeps the author it names even without read permission on the users entity: the field-level filter no longer strips the createdBy/updatedBy references for the missing read right, so an app writing in the asking user's name is not stamped as the author itself.
- 99284c0: 👤 The versions and the "latest changes" name the record's author: a write whose author was set through the createdFields override (an app writing in the asking user's name, an import replaying the source's editor) is announced on the content bus with that author as the actor, not the acting account.

## 0.8.2

### Patch Changes

- c9fc12f: 📣 Every write of an app record (install, update, registration) is announced as `app:update` under the source `["app", <hid>]` on the event bus, so a browser can refresh what the app delivers.
- 99b206a: 🔌 An app installed, re-registered or moved after the api came up is reachable at once: the app proxy is one wildcard route per kind (`/apps/<app>/ui`, `/apps/<app>/api`) that looks the app's address up per request instead of registering a fixed upstream per app at boot. An unknown app answers 404, one without a running instance 503.

## 0.8.1

### Patch Changes

- 🔁 App containers started by the core come back after a host or Docker restart; an app stopped through the core stays stopped.
- 5ecb508: 🛡️ An app record deployed as configuration before the app was installed on this host (no instance, no host or port) no longer crashes the api at boot: the proxy for it is skipped with a warning until the app is installed.
- 1dc0c50: 🐛 A record populated through a reference (a product's price calculation, say) shows its current values after it was edited: the reference cache took the record's hid from the event slot that a content write fills with the before/after documents, so an edited record kept its old values there until the api restarted.
- 5ecb508: 🔄 The url of an app widget's bundle carries the app's installed version, so after an app update the browser fetches the new bundle instead of serving the previous one from its cache.

## 0.8.0

### Minor Changes

- 0017a56: 🖼️ App-provided widgets sit in a form like the built-in ones: the web draws the frame around an app input widget — a card with label and description for a document field, an outlined fieldset for any other — and labels an app display widget like every core display. The frame is configuration, not widget code: a widget type names its default (`frame`), every instance offers `hideLabel` and `frame` (inputs) or `displayLabel` (displays) in the designer, injected into the type's configuration schema by the api. Widget SDK 1.2.0.

### Patch Changes

- 2f5ac11: 🧭 The Administration persona is listed after all other personas by default instead of second. Reordering the personas in the menu designer still decides the order.
- 0017a56: 🗂️ The backwards-reference list widget can drop its outlined fieldset (`frame: none`) and show every referenced record as a card (`itemDesign: card`) — both options in the designer, so a list of positions reads like a stack of cards instead of rows in a box.
- 212680d: 🧩 A configuration file that overrides a system-provided configuration (the Home dashboard, say) now replaces it entirely. It used to be merged into the built-in one by position, so the built-in greeting's hour condition landed on the first placement of an installation's own layout and hid it outside those hours.
- 5839ab4: 🧩 Reordering fields in the form, display, dashboard, view, layout or menu designer no longer hands a placement the widget or condition of whatever sat at its position before: a cleared override sent as `null` now really clears. The config resolvers built the update twice (once themselves, once in the service against the stored record), and the second build read the cleared key as "unchanged".
- 4961f93: 📅 Dates switch between the exact timestamp and "5 minutes ago" with a click; the other form stays in the tooltip. The choice is remembered per place — a date widget, a timeline — so switching one never changes another. The date display widget got a "Default display" option (absolute or relative); the separate relative widget is legacy and renders through the same component.
  `FieldWidgetType.6a0000000000000000000088` (Relative Date) is legacy — configure `DisplayDateDefault` with `defaultMode: relative` instead; the his configs and the comment system widget are moved. Inside a table row the click stays with the date (propagation stopped).
- bf7486f: 🧩 Apps can provide field widgets as ESM bundles: a `fieldWidgetType` configuration document with a `source` (app, entry, export) registers an input or display widget that the web app loads at runtime and renders like a built-in widget, with the host's React, MUI and form hooks shared through an import map; the widget appears in the designer's chooser, and when the app is not available the field shows a notice and its default widget instead. The `herp-widget` SDK package carries the runtime contract, the build preset and an example.
- 451bcd6: 🏷️ The type chips in the command palette combine again: several types can be selected at once, and a selection of more than one type keeps the per-type mix so no single type fills the list.
- 81762bd: 🔤 A "contains" filter with regex options no longer fails with "options set in both $regex and $options": the options become the pattern's flags before the query reaches the database.
- 29e2e92: 🏷️ Every record now arrives with the label the API resolves from its entity's reference label template, so lists like "Latest Changes" show "date · calculation number" instead of guessing a field. A label that still falls back to a long field is cut at 160 characters.
  every schema carries a reference label template (`SchemaBase.setReferenceLabel`; content schemas take the entity's `defaultReferenceLabel`, a schema with a `label` field defaults to it) and the generic LabelService attaches `_label` in every resolver's single and list reads and to populated references; `getLabel` prefers it after an explicit `labelField` and takes a `maxLength` (160 default, -1 for all). herp-connect's `getLabel`/`labelize` read `_label` too and no longer fetch the entity template or populate on their own.

## 0.7.3

### Patch Changes

- 81d5eb7: ⚡ The view, menu and usage resolvers populate their items a few at a time instead of strictly one after another, and the menu list maps actions by hid instead of searching the list per menu.
- 3758ebe: 🧯 A content list request cannot ask for more than 500 records per page, and the api accepts request bodies up to 16 MiB so a large record save no longer fails with a bare 413.
- 5aabb4f: ⚡ The content schemas of all entities are populated side by side at boot instead of one entity after another, and registered in entity order.
- 297edb6: ⚡ A content list matches on stored fields before its backwards-reference `$lookup`s run and only the conditions on looked-up fields after them, so the lookups join the filtered set instead of the whole collection.
- 1399b6c: 🧮 Measure and percentage fields calculate expressions like the number field: 10+2 becomes 12 on leaving the field.
- 4ff989e: 🪪 A reference holding a value that is not a record id (a plain label, a stale token) fails as a validation error that names the field, the schema and the value, instead of a bare "input must be a 24 character hex string" server error.
- 95fbecf: ⚡ At runtime — no designer store, no pending change, no saved snapshot — a field display renders the embedded field as is instead of walking the designer hydration for every cell; table rows are memoised and resolve their entity keys through a map instead of scanning every entity field per cell.
- fc54dca: 🔎 Identifiers typed without their separators (an article number without hyphens, say) are found by the search, and the command palette shows results for every matching type — with the hit count on each type chip — instead of one type crowding out the rest.
  🔁 Exact search attributes get a compact companion in the index; run a reindex so existing records pick it up.
- 91a74a3: 🧯 At most three thumbnail generations run at once process-wide; a gallery of uncached assets used to start one buffered render per asset in the same tick.
- 1641537: ⚡ The translation templating skips its regex passes for plain keys — it runs per label, per cell, per render, and almost every text carries no `{{…}}` at all.
- 17dbc7e: 🧹 New untranslated keys are collected and written once per language every two seconds instead of rewriting the whole untranslated catalog for every single key, which raced the previous unawaited write on the same file.
- 39f8f97: ⚡ The authenticated user is held for fifteen seconds per hid (concurrent requests share one load) and dropped on any write to users or roles, instead of being read and schema-built from the database on every request; an api-key socket verifies its signature once a minute instead of on every message.

## 0.7.2

### Patch Changes

- ed3fd60: 🔗 "Used in" on assets and records lists references from specifications (dynamic document values) and from fields nested inside document fields; previously it said "No usages found" while deletion was still blocked. Usages you are not allowed to read are reported as a hidden remainder instead of vanishing.
- ea23303: ⚡ `BaseCollection.values` returns the live values (typed readonly) instead of a deep clone on every access; `cloneValues()` stays the explicit copy. Every domain class already read its values without a clone — the plain BaseCollections that still cloned were the throwaway results of `Schema.build` and `SchemaStarter.build`, so every content build, every nested document validation and every Field construction copied its whole output once just to read it.
- 7824597: ✍️ Typing in a shared form over a slow connection no longer loses characters: what you typed in the last seconds, and the field you are in, outrank a late collaboration snapshot, and a resync can no longer switch that protection off for the rest of the session.
- 1149f92: 📅 Typing or deleting the year in date fields works again — the picker no longer snaps back to the old value while you type, a cleared date really clears the field, and a half-typed date is only stored once it is complete.
  🌍 The date input format and the date-time display format come from the translation strings `dateInputFormat` and `dateTimeFormat` (date-fns tokens, like `decimalSeparator`), so a language can use its own notation; the picker mask is derived from the input format. Unset keys keep `dd.MM.yyyy` / `dd.MM.yyyy HH:mm`.
- 3e2171e: ⚡ Document and block fields build their validation schema once per instance (per branch for blocks) and only re-stamp its path per call, instead of rebuilding it — every sub-field through getFieldInstance and Joi — on every validation of every read that arrived without a SchemaCache: single-record reads, reference resolution, deletes.
- b7c4d8b: 🧾 Specifications and attributes on product and variant displays now show their real values — measures with unit symbol, references and files as the linked record or file tile — instead of `[object Object]` or raw ids, in the order the specification defines.
- 43cd3b3: ↕️ Reordering the fields of a record-authored specification by drag and drop is kept — the position is now stored explicitly on each entry instead of being read from the map's key order, which the collaboration sync could not carry, so the old order no longer snaps back.
- 7414b50: 🧹 Silence two dev-console warnings in input widgets: escape the number widget's HTML `pattern` for the `v` regex flag and pass the Autocomplete tag `key` to `<Chip>` explicitly instead of spreading it.
- c98b198: ⚡ Calculation results in the command palette (⌘K) appear instantly — local sources such as the calculator and menu navigation no longer wait for the record search to answer.
- 5e67e01: 🔍 Search indexes are created at boot for every search-enabled entity (and again after an entity configuration changes). An entity that was just made search-enabled no longer breaks the federated content search for every other type until someone reindexes — a type without an index is simply left out of the query until its first reindex fills it.
- 58aca30: 🕒 Several quick saves of a record by the same person now collapse into one version instead of one entry per save; the surviving version keeps the snapshot of the last save and describes the whole edit.
  ⚙️ The version squash window is configurable per entity (`versionSquashWindowMinutes`, 0 keeps every save) and has a system default (`app.versions.squashWindowMinutes`, 10 minutes).

## 0.7.1

### Patch Changes

- 739b579: 🔐 The Admin and System menus are offered only to users holding the `System` read permission. Everyone else no longer lands on the Admin Overview, whose live tiles polled the core state, apps and workflow jobs every two minutes and surfaced a permission error each time.
- 739b579: 🔌 A request to an app that its container does not answer is logged with the app's name, the upstream, the path and the error code, and answered with the proxy's own status — instead of a bare "FastifyError" without any message.
- 739b579: 🧩 When an app answers a task start with an error status, the core reports the app's HTTP status and message instead of "no connection to app".
- 739b579: 🖼️ The preview of an asset whose file is missing from the blob store answers 404 like the blob route does, instead of failing with a server error and a "Blob not found" log entry on every render of the gallery.
- 9cb2043: ⚡ System log lines are appended asynchronously and in order instead of with a synchronous write that blocked the event loop on every logged error — including each routine 400/403 the REST error handler logs.
- 7c4024e: ⚡ Asset blob and preview downloads carry an `ETag` (the content-addressed key) with `Cache-Control: private, no-cache`, so an unchanged file answers 304 without a body. The blob route no longer opens the stream twice per request.
- f5825e6: 🧹 Collaboration rooms opened over REST no longer live forever: REST callers leave the room after their request, a form room with no user for five minutes deletes itself, and a per-socket context room dies with its socket instead of with the whole namespace. Socket handlers test for a document with `hasDocument()` instead of cloning it on every message.
- ff79471: ⚡ A content list runs its page query and its total count side by side instead of one after the other, and the rows of a populated page resolve their references ten at a time instead of strictly one row after another.
- 739b579: 🧩 Opening a root context (the first websocket connect of a session) no longer fails with "Cannot convert undefined or null to object" on an installation whose server config carries no `configurationValues` — the key is optional and defaults to an empty set.
- 739b579: 📅 A calendar-date field (`dateOnly`) accepts an ISO date-time and collapses it to its calendar day, so a filter or workflow value like `{{date(now-5y)}}` validates instead of failing with "is not a valid date (expected YYYY-MM-DD)". Timeline sources, display filters and workflows writing such fields work again.
- 739b579: 🧱 An entity whose content schema cannot be built at boot is reported as a system log message naming the entity and the cause (it used to be a console line only, surfacing later as "Schema … does not exist"). A search reindex or repair skips such an entity instead of aborting the whole run.
- 9a30839: ⚡ Event log entries are constructed instead of schema-built on every emit (each content write emits one carrying the full before/after documents), and the in-memory history now keeps the newest 100 events instead of the oldest.
- 850836a: ⚡ Resolving a field schema by type returns the static schema instead of deep-cloning a SchemaStarter with its whole Joi graph on every reference resolution of a field, and `partialSchema` copies the schema shallowly instead of deep-cloning a field tree it replaces anyway.
- f916e19: ⚡ Typing in a form no longer re-renders every field: the field layer hands each field a stable path, the per-field layout registration runs once per path instead of every render, the error reporter effect has its dependencies, the change tracker copies only object values, and the per-container error badge subscribes to its own fields' error count instead of the whole field record.
- e738523: ⚡ Menus and personas start loading as soon as the user is known, in parallel with the translations, instead of only after the translation gate has opened — one round-trip less on the way to the first view.
- 4be1947: ⚡ A reference field loads its option list when the picker opens (or a search term is typed) instead of the moment the form renders, so a form with many reference fields no longer fires one list request per field before the record itself has arrived. The selected value still displays through its own lookup.
- 739b579: 🔍 Reindex and repair of the search no longer abort with "timeout of 5000ms has exceeded": the core waits up to ten minutes for each Meilisearch task instead of the SDK's five seconds, so large collections index in one run.
- 3793010: ⏱️ Every REST response carries a `Server-Timing` header (auth, tenant, db, build, populate, permission, total) so a slow request can be attributed in the browser's network panel without a profiler. The accumulator travels through an AsyncLocalStorage, so instrumented spots need no request handle and run untimed outside a request.
- 5c590a8: ⚡ The default tenant is resolved once and held until a tenant is written, instead of re-verifying the cached id with a `countDocuments` on every request that carries no `X-Tenant` header. The content bus (`system/tenants` create/update/delete) and the install flow drop the cache.
- c5a191c: ⚡ The free-text search probe of a content list fetches only the hids of the filtered set (a projection) instead of building and validating up to 1000 full records just to read their ids.
- 15315a4: ⚡ A table view asks the list request to populate its reference columns, and the reference display widget renders an already populated value without a lookup of its own — 50 rows with three reference columns were up to 150 extra requests after the list had arrived.
- d0f9220: ⚡ Vocabulary terms, dynamic attribute definitions and the scoped filter schema keep their result for a short stale time instead of refetching on every widget mount — several widgets on one vocabulary in one form share one fetch, and the live content events still refresh them. The managed-app container poll pauses while the tab is in the background.

## 0.7.0

### Minor Changes

- 📦 **Bulk operations.** Select several records in a table, card list or kanban view and change them in one go: set, clear, append or prepend a value, add or remove items of a list field — with a preview of the resulting patch and live progress while it runs. Bulk delete removes the selection the same way.
  🙈 A view can hide the bulk-operation UI with the new disableBulkOperations setting; the dashboard views for latest changes and comments use it.
- 🧬 **Dynamic documents.** Two new field types work as a pair: a Dynamic Document Schema field defines a structure, and a Dynamic Document Values field builds values against a referenced schema — both can live in different entities. Schemas can inherit from and compose with each other, and values are indexed, filterable and offered as filter fields directly in views. A view can also pin a value so all records share one context.
  ✏️ **Editing dynamic documents.** Values get their own input and display widgets with per-attribute widget selection, drag-and-drop ordering and copy & paste. Values can be prefilled from a referenced record and stay live: a chain toggle per attribute shows where your value matches or deviates from the source, with click-to-restore.
  🤝 Dynamic document values sync in real-time collaboration like every other field.
  🛡️ Schema updates replace instead of merge so deletions persist; rename collisions can no longer destroy entries; invalid input no longer erases stored values; required is enforced on create only; the composite structure is sent completely; usage counting finds hids inside dynamic document values and the adapter refuses non-built filters.
- 🏷️ **Vocabulary field.** A new field type for controlled terms with an optional list of allowed terms. Terms are created inline from a tag-style widget, term writes are serialized per vocabulary, retired terms refuse re-adding with a clear message and failures show inline in the widget.
  📏 **Measure field.** Amount and unit as one composite value with a base-unit conversion, backed by the new units list; currencies work the same way for the currency dimension.
  🧮 **More field types and formats.** New date-only, percentage and phone fields, and string fields can enforce a url or email format.
  📋 **System lists.** Built-in lists for languages, countries, currencies, timezones and units feed enumeration fields, and an enumeration can restrict itself to a subset of a list's items.
  🪄 **Expression defaults.** A field default can be an expression over the data context and resolves when a record is created; unresolved defaults fall back to store mode. Serial fields with a context expression resolve two levels of references.
  🖼️ Every field can render with a fieldset border layout.
- 🔎 **Autocomplete on reference fields.** Reference and multiple-reference widgets search while you type instead of opening a list, and the reference view form needs one click less to pick or create a record.
  🎯 **Reference filters everywhere.** The filter configured on a reference field now applies in the picker of views and forms — resolved with the field's own position and appended to the selection view — and the reference filter option gets a proper filter widget. The list stays blocked while the filter cannot resolve.
  🔗 **Backwards references in create mode.** A backwards reference field prefills its defaults from the calling record's context and got a cleaner design when the host record is still being created.
- 🧭 **Tabs keep their own history.** The browser back button navigates back inside the active tab, "Save & go back" follows the same path, a newly saved record resolves its tab title, and split view navigation and tab focus behave reliably.
  ⚡ **Views load from a cache.** Views show cached data instantly and refresh in the background, updating in place when the refetch returns.
  🚧 The static home section is gone and unknown routes land on a not-found page.
- 🔀 **Convert node for workflows.** A new workflow node converts a measure between units of the same dimension.
  💬 Comments are published on the event bus, so workflows and other listeners can react to them.
  🔤 Filters gain a startsWith operator.
  🏢 The current tenant is available as a data context contract for expressions and pills.
  🧱 Context publishers survive a tenant or schema switch, client-owned context keys stay out of the shared document, and configuration errors report what is actually wrong.
  🗄️ Fields can ask the storage adapter for an index; unique fields get a partial unique index so optional unique fields no longer collide on missing values.

### Patch Changes

- 🔓 Content without tenant scoping is handled correctly in search and CRUD.
  👤 Uninstalling an app keeps its user and only revokes access, so a reinstall reuses the same user.
  🛠️ Form designer no longer tries to create a virtual `_hid` field, and slot placement keeps the slot order instead of remapping it randomly.
  🐛 Editing a record with an empty value whose default is an expression no longer fails with a server error, and validation errors point at the correct field.
  🧵 Every shared-document mutation runs through the patch queue and socket namespaces catch async rejections; schema preparation recurses into deeply nested schemas; REST updates share one preparation pass; translation spam in untranslated files is gone.
  🏢 Permission population never strips the injected system tenant reference, even without read rights on tenants.

## 0.6.7

### Patch Changes

- fix missing asset permission to create new assets for User role on installation

## 0.6.6

### Patch Changes

-   - 🗑️ removes websocket logs

## 0.6.5

## 0.6.3

### Patch Changes

- 🕒 **The timeline shows what actually changed.** A change inside an embedded document or a list is now reported down to the single field it touched — `Positions → #1 → Amount: 10 → 11` — rendered with that field's own formatting, instead of printing the whole record into the feed. Entries recorded earlier benefit too.
- ⚡ **Live updates stay connected when apps are installed.** An installed app's proxy could take over the core's realtime connection, which left clients retrying with "Server is not available"; core realtime and app interfaces now use separate channels.
- 🔐 **A tidier sign-in.** The login screen now matches the installer, with the herp wordmark above the card.
- 🔌 **Expose an app to the outside.** App developers declare the ports their app serves in its `manifest.yml`, and admins map each one to a host port from the app's management view — so services such as WebDAV file access can be reached directly instead of only through the core.
- 🎨 **Label a record once, everywhere it is referenced.** An entity can now carry a default reference label — an expression over its own fields, picked from the pill selector — and every reference to that type follows it, instead of configuring the label on each widget or living with the generic title/name guess.
- 🧩 **Data input per field.** A form can enable the expression pill picker for individual fields instead of all of them, and it now also reaches widgets that bring their own data input.
- 🔀 **Workflow designer saves dialog-button changes.** Toggling whether a button of an Ask-user-input node submits the form values no longer went unnoticed by the save gate, and removing a button no longer brought it back.
- 🔄 **Core self-update reaches the database again.** The update candidate is attached to the same Docker networks as the running core, so an update no longer fails on an isolated container.
- 🛠️ Fixed the deployment CLI commands and the documented deploy steps; added a type-check gate for the web app.
- 🧹 Split the apps module into per-concern files (container, install, registration, update) with their specs alongside.

## 0.6.2

### Patch Changes

- 🏠 A built-in Home dashboard greets you by name and shows the latest changes and latest comments side by side.
- 🏢 Installation now has a second step to set up the first tenant — organization name, timezone and base currency.

## 0.6.1

### Patch Changes

- 📡 Real-time updates now connect reliably behind HTTP/2 reverse proxies — the client prefers WebSocket, fixing a false "Server is not available" reconnect loop.

## 0.6.0

### Minor Changes

- 🔀 2c36524: This rewrites the complete workflow code of herp. A new designer in the admin area allows users to create tons of workflows easy with drag and drop. Apps can be installed and used in workflows. The new job area tells you each run of a workflow with all data processed. External runner handling the execution of jobs.
- 🔐 70ac9d6: Improves authentication to use refresh token and session cookie for storage.
- 🔑 07be6ce: Add API Key authentication for apps and other tools you want to connect to herp.
- 🖼️ Asset module. Content-addressed blob storage with a disk adapter, GC sweep and core-generated thumbnails; built-in Image and Document asset types; an upload/streaming API with cookie-based media auth for browser-native loads; per-AssetType version retention with autosave squashing. Admin gets an asset browser and AssetType CRUD; content gets asset field widgets, a viewer and reference-aware delete protection.
- 🧩 Data context and expressions. A new `herp-context` package with a context contract registry: scoped designer pickers that read a ConfigContext allowlist, host context published from `<Form>` and gated in visibility filters, per-user context value channels with deterministic naming, translate/count transform pills, user-mention pills (`@username` / `@all`) and arithmetic expressions evaluated inside number widgets.
- 🔄 The herp core updates itself like a service. It reads its own version from its `manifest.yml`, detects the container it runs in and the image it follows, and offers a review-and-apply update flow with a candidate boot that swaps the running core only after a successful start.
- 🎨 App-builder / designer overhaul. View and Table designer with per-column display-widget overrides, configurable defaultSort/defaultLimit and a table-only hideHeader. Layout designer gains visibility groups and per-placement conditions, wrapper elements for visual grouping, badge/message standalone elements and horizontal alignment on slot elements. A reusable single-field editor brings field data-migration decisions to the save gate, a scoped widget picker enables per-variant widget overrides, and a global modal stack with a path bar replaces the nested configurator chains. The Welcome page is replaced by an Admin Overview dashboard.
- 🗂️ Filtering and views. Predefined and user-saved filters with a saved-filter menu, reusable filter fields and always-appended default filters that carry context values, nested `$or`/`$and` logical operators, filtering by the synthetic `_hid` identity, and a new CardListView view type with a generic display chooser and shared pagination.
- 🧱 Migration engine. Shipped migrations run in order and exactly once, data migrations are separated from configuration with a two-layer version bump (squash config, preserve data migrations), operations report a `changeKind` instead of a boolean and announce each changed object while running, and finding the target state already in place counts as done rather than a failure.
- 🛡️ Content-permission aware configuration. Config reads, create/edit-form menus and timeline reads are gated on the underlying entity's content permission, and each record carries a per-record `_can`, rendering a read-only form when update is forbidden.
- 🔍 Full-text search across content, backed by Meilisearch with an in-memory fallback. Federated cross-type relevance for multi-type search, per-type permissions, exact-match fields (per-field typo-tolerance opt-out) and a global command palette (cmd+K). Content is indexed on change and on demand; drift repair, reindex and a scheduled weekly reset are available over REST and from a System dashboard card.
- 🔌 Managed apps platform. Install, update and uninstall apps from the admin area through a wizard that reviews and classifies everything an app delivers before it is applied. Apps are described declaratively by a `manifest.yml` and a `defineService` SDK entry, and ship their own configuration, versioned migrations, icon and per-version release notes. Includes the container-runtime abstraction, host bind-mounted app config, on-demand health probes, hourly update discovery, and candidate-based updates that swap the container only after a successful run. First apps: WebDAV file access, shipping and backup.
- 🕒 Record activity timeline, comments and notifications. A GitHub-style timeline aggregates versions, comments and plug-in entries per record with per-source permissions, cursor pagination (load older) and its own admin designer with live preview. New comment module with hierarchical permissions, @-mention typeahead in editors, and notifications with live delivery, mention enrichment, deep-links, native OS integration and retention.
- 📜 Content versioning and history. A full snapshot store with per-entity opt-out, light-history change tracking via an EventLog, and a read/reconstruction layer with hierarchical permissions — surfaced through generic versions and usages slot elements including previous-version download.

### Patch Changes

- 🐛 Numerous stability and correctness fixes across collaboration/sync (acknowledged-baseline reconciler, compute barrier for derived fields), the designers and modal stack, search indexing and reverse-reference invalidation, workflow execution, permissions and the REST layer.

## 0.5.1

### Patch Changes

- 15dbaad: 🚀 Add CI stuff to this repository
  🚤 Speed up testings
