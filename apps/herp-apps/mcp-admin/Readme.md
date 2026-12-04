# MCP Admin

Gives an administrator's [MCP](https://modelcontextprotocol.io) client (Claude Code, LM Studio, …)
tools to read and build the herp configuration: bundles, entities, fields, forms, views, menus,
workflows and the other config types. It can also read and write records (no delete) and read the
docs of the installed apps. Every call runs with the rights of the caller's api key.

This app is for building herp. The **MCP Server** app (`mcp.herp.app`) is the other one: it
serves the AI tasks an admin defined, for users and for herp's own apps.

## How it works

- The app serves a **stateless Streamable-HTTP MCP endpoint** on the ingress port: `POST /mcp`.
  `GET` and `DELETE` answer 405.
- Callers authenticate with their herp api key pair in two headers. The app signs the herp api
  requests with that key pair, so the role of the **caller** decides what a tool may read and write. A
  request without both headers answers 401.
- The app asks for no permission, ships no configuration and has no settings. Its own key is
  never used for a tool.
- There is no route through herp's app proxy. A request through the proxy is a delegated one,
  and herp never gives a delegated request configuration rights.

## Connect a client

Claude Code:

```sh
claude mcp add --transport http herp-admin http://<host>:<published port>/mcp \
  --header "X-Herp-Api-Key: <api key>" \
  --header "X-Herp-Api-Secret: <api secret>"
```

Other clients (LM Studio example):

```json
{
  "mcpServers": {
    "herp-admin": {
      "url": "http://<host>:<published port>/mcp",
      "headers": {
        "X-Herp-Api-Key": "<api key>",
        "X-Herp-Api-Secret": "<api secret>"
      }
    }
  }
}
```

- **The port must be published.** The manifest asks for ingress port 7100. Nothing is reachable
  until the operator maps it in the app's ports and chooses the host port.
- **The key travels in clear text on plain http.** Use `localhost`, or put TLS in front of the port.
- Use the api key of a user whose role may read and write the configuration, usually an
  administrator.
- With the name `herp-admin` Claude Code offers the prompt as `/mcp__herp-admin__setup`. The
  command is built from the name the server was added under.

## Tools

### Read tools

All of them are marked read only (`readOnlyHint: true`).

| Tool | Input | Answer |
|---|---|---|
| `list_config_types` | none | The types the tools know, with the hid prefix and whether the type has a schema, can be written, can be deleted. |
| `list_config` | `type`, `bundle?`, `limit?`, `skip?` | Short rows of the type's documents: `_hid`, `name`, `label`, `bundle`. |
| `get_config` | `type`, `hid` | One document, whole. |
| `get_config_schema` | `type` | The schema of the type, without the filter schema. |
| `list_field_types` | none | The field types, each with the schema a field of that type takes. |
| `list_widget_types` | none | The field widget types, each with its configuration schema. |
| `get_layout_element_schemas` | none | The settings schemas of the parts of a layout: `fieldset`, `wrapper`, `pageArea`, `slot` (its presentation keys) and `sidebarRail`. The slot elements are in the schema of a form and of a display. |
| `list_workflow_node_types` | none | Short rows of the workflow node types: `id`, `group`, `subGroup`, `label`, `description`, `trigger`, `container`, `alwaysSuspends`. |
| `get_workflow_node_type` | `id` | One node type, whole, with its schemas. |

- `list_config` reads the whole list from herp and filters by bundle and pages in the app, because
  not every list route of the core filters or pages. `bundle` is the `_hid` of a bundle. `limit`
  is 50 by default and at most 200. `length` counts the rows after the bundle filter.
- A failed call to herp comes back as a tool error with herp's own reason, for example
  `Error: herp answered HTTP 403: …`.

### Write tools

| Tool | Input | Call to herp | Marked |
|---|---|---|---|
| `create_config` | `type`, `values` | `POST <path>` | `readOnlyHint: false`, `destructiveHint: false` |
| `update_config` | `type`, `hid`, `values` | `PUT <path>/<hid>` | `readOnlyHint: false`, `idempotentHint: true` |
| `delete_config` | `type`, `hid` | `DELETE <path>/<hid>` | `readOnlyHint: false`, `destructiveHint: true` |

- The role of the caller's api key decides per type in herp whether the write is allowed.
- **An update is partial, and herp merges below a sent key.** A top-level key that is left out
  keeps its value. Below a sent key herp merges with the stored value: an entry of a map or a
  document that is left out stays, a list item is matched with the stored item at its position
  (or with the same `_hid` where the items carry one), and a list is as long as the sent one. An
  entry is removed by sending it as `null`. A field document is merged in another way: a sent list
  replaces the stored list whole. An entity's `fields` is sent as the full map, see the guards.
- **`null` on a top-level key does not clear everywhere.** herp takes it back from the stored
  value on a field, and on a workflow or an asset type it clears only the description. The
  answer of `update_config` does not show whether something was removed, so read the document
  back with `get_config`.
- The answer of create and update is the saved document reduced to `_hid`, `name` and `label`.
  Delete answers `{ "deleted": "<hid>" }`.
- `delete_config` works only for the types with "Delete: yes" in the table below. A bundle is
  deleted only when it is empty, see the guards.
- There is no undo. What a write changed is in the yml files of the configuration; use git there.

### Guards on writes

herp has no guard of its own for the writes below, so the app refuses them before the write. An
update that needs a guard reads the stored document first, once and past the cache.

- **An entity update whose `fields` is not the full map.** An update that sends `fields` must
  send every stored key with its hid, and the new fields next to them. A stored key sent as
  `null`, or with another field under it, takes the stored field out: herp then deletes that
  field's values in every record and still answers the field as kept. A key that is left out is
  refused as well: herp's field diff (`EntityService.updateEntity`) takes every stored field out
  that is missing from the map it gets, so the app does not rely on a merge before it. The error
  names the fields. The system fields (`createdAt`, `createdBy`, `updatedAt`, `updatedBy`,
  `deleted`) may be left out, herp keeps them. A stored field sent under a second key is refused
  too. An update without `fields` needs no read.
- **A new field under a key that is not its name.** herp links a field that is new in an entity
  under its key. When the key is not the field's `name`, it writes a second field file under the
  key's name with the same hid but only `fieldType`, `label` and `_hid`, and that copy can win on
  the next start and break the entity. So for every field hid the stored entity does not hold,
  an update reads the field (`GET /fields/<hid>`, past the cache) and refuses a key other than its
  name; the error names the key to use. A field that is already linked under another key stays
  allowed, that link is not new. A field that cannot be read, or a key whose value is no field
  hid, is refused too.
- **A new entity with fields.** herp writes the config file of a new entity with an empty
  `fields` map and links none of the sent fields (`EntityService.createEntity` sends only
  `ensureEntity`), while the running system holds them. A later update sees them as stored and
  never links them, so after a restart they are gone. So `create_config` refuses `fields` with a
  key other than a system field key, before any call. Create the entity without fields, then add
  them with `update_config`: the full map, each new field under its own name.
- **A field update that changes `fieldType`.** When `values` holds `fieldType`, the app refuses
  another type than the stored one. The unchanged type passes.
- **An update that changes `name` or `bundle`**, for every type. herp has no rename on its
  update routes: it finds a config file by name and bundle, so a new name leaves the running
  system and the yml apart (entity, field) or writes a second file with the same hid (bundle,
  menu and the others). The unchanged value passes.
- **The delete of a bundle that is still used.** herp refuses only its system bundle; any other
  one it unlinks, and its documents then point at a bundle that is gone. So the app first reads
  the list of every type in the table below and the installed apps (`GET /apps`), past the
  cache, and refuses when a document or an app names the bundle. The lists are read as the
  caller, so the check sees what the caller's key may read.
- **`__migration`** in `values`. It is herp's channel for decisions about stored values, and
  the tools never send one.
- **A name outside `[a-zA-Z0-9_-]+`**, also for the field keys of an entity.
- **A reserved key** (`constructor`, `prototype`, `toString` and the other members of
  `Object.prototype`) as a top-level key or as a field key. A `__proto__` key is dropped by the
  parameter check and never reaches herp.
- **A `_hid` on create**, and on update a `_hid` that is not the document's.
- When a stored document or a list cannot be read or checked, nothing is written. That includes
  an entity that comes back without its `fields` map (a real entity always has its system
  fields) and a new field that cannot be read.

Not guarded: a new required field on an entity that has records gets no backfill. The guidance
tells the model to create fields optional or with a default.

### Content tools

Records are the data of an entity, for example a PDF template is a record of the entity
`pdfTemplate` in the bundle `pdf`. These tools read and write them through herp's content routes.
The MCP connector sends no tenant, so all content tools work in the default tenant.

| Tool | Input | Call to herp | Answer | Marked |
|---|---|---|---|---|
| `list_content` | `bundle`, `entity`, `filter?`, `limit?`, `sort?` | `GET /entities/<bundle>/<entity>` (only with a filter or a sort), then `GET /content/<bundle>/<entity>` | `{ count, total, results }`, plus a `note` when not all matches are shown | `readOnlyHint: true` |
| `get_content` | `hid`, `populate?` | `GET /content/<bundle>/<entity>/<hid>` | The record, whole | `readOnlyHint: true` |
| `create_content` | `bundle`, `entity`, `values` | `POST /content/<bundle>/<entity>` | `_hid` and `_label` of the new record | `readOnlyHint: false`, `destructiveHint: false` |
| `update_content` | `hid`, `values` | `PUT /content/<bundle>/<entity>/<hid>` | `_hid` and `_label` | `readOnlyHint: false`, `destructiveHint: true` |

- **There is no delete tool, on purpose.** The model tells the admin which records should go.
- `bundle` and `entity` are names (`pdf`, `pdfTemplate`), not hids.
- `filter` is a map of a field name (or a path like `address.city`) to a text, number or boolean.
  Each one must match exactly. `limit` is 20 by default and at most 100. There is no `skip`: the
  `note` tells the model to filter more exactly instead of paging through everything.
- `sort` is `{ field, direction? }`, descending by default. `populate` takes at most 32 field
  paths, the cap of the core.
- herp ignores a filter on a path it does not know, without a word. So with a filter or a sort,
  `list_content` first reads the entity as the caller and refuses a key whose first part is no
  field key of the entity. The error names the valid keys. `_hid`, `createdAt`, `updatedAt`,
  `createdBy` and `updatedBy` may be used as a whole key.
- `deleted`, `tenant` and `_id` are refused as filter keys and sort fields. herp puts the caller's
  filter after its own conditions, so such a key would replace them.
- herp answers 200 with an empty body for a record of another tenant, a guarded row the caller may
  not see, or a record that does not exist. So `get_content`, `create_content` and
  `update_content` refuse an answer that is no record with a `_hid` (on an update, the same
  `_hid`): "herp saved nothing" or "herp gave no record", never a success.
- **How herp merges an update.** A top-level key that is left out keeps its value. A key sent as
  `null` is emptied, and a required field cannot be emptied. Below a sent document or map herp
  merges with the stored value: an entry that is left out stays, an entry sent as `null` is
  removed. A sent list sets the length (`[]` empties it), and each sent item is merged with the
  stored item at the same position. So a key left out of an item comes from the stored item there.
  To reorder or remove items, send every item whole. Two kinds of list fields differ: with the
  option `stableItemIds` an item is paired by its `_hid`, and an item sent without a `_hid` is a new
  item; with `updateItems: "replace"` the items are taken as sent, with no merge. A list inside a
  map entry is merged by position at any depth (`FieldKeyValue` uses lodash `merge`) and never gets
  shorter, not even with `[]`. To shorten it, send the map entry as `null` first, then send it
  again. Because `null` and a shorter list remove values, the update is marked destructive.

Guards before any call:

- A bundle or entity name must be of `[a-zA-Z0-9_-]+`.
- A hid must be a content hid, `Content__<bundle>__<entity>.<24 hex digits>`, with plain names in
  it. It goes into a URL path, so a hid with `/`, `?`, `#`, `%` or a dot segment is refused.
- A reserved key is refused anywhere in `values`, also nested and in lists: `__proto__`,
  `constructor`, `prototype` and every key that starts with `__`.
- A system field is refused as input: `_hid`, `_id`, `tenant`, `createdBy`, `createdAt`,
  `updatedBy`, `updatedAt`, `deleted`. herp sets them itself, and `deleted` would delete a record.
- Filter, sort and populate paths are names joined by dots, without a reserved name at any part
  (`constructor`, `address.__proto__`).

### App docs tools

| Tool | Input | Call to herp | Answer |
|---|---|---|---|
| `list_apps` | none | `GET /apps` | The installed apps: `_hid`, `name`, `label`, `version`, a short `description` and `docs` |
| `get_app_docs` | `app` (name or hid), `page?` | `GET /apps` and `GET /apps/<hid>/docs` | Without a page the readme and the list of pages (`name`, `title`). With a page that page. |

- Both need the permission to read `App`, as the app page in herp does. Both are read only.
- `docs` in `list_apps` is `expected` when herp reads the docs out of the image the app's
  container runs or out of the app's image (a managed app with a container or an image), `maybe`
  when herp asks the running app for them (an app herp does not manage, for example one started
  with `pnpm dev`), and `none` for a managed app with neither a container nor an image.
- The answers stay lean. The images herp sends as bytes are never passed on. An image in the
  text becomes `[image left out: <alt text>]`, and the answer counts them in `imagesLeftOut`.
- When herp has no docs for an app, `get_app_docs` answers a plain text that says so and why.
- The app is looked up in the list first, so only a hid that herp listed, and of a path-safe
  shape, goes into the docs path.

## Guidance

- The server sends **instructions** with `initialize`: build structure only through config and
  logic in workflows, read the schema and the document before writing, how an update merges
  below a sent key and where `null` clears, read back after a removal, never a hid on create,
  the name rule, the save order (bundle, field, entity, layout, view, form, display, menu,
  workflow), new fields optional or with a default, an entity is created without fields and gets
  them by update, an entity update sends the full `fields` map and a new field goes in under its
  own name, never remove or retype a field, never
  rename or move a document, leave the system bundle and app bundles alone, delete a bundle
  only when it is empty, roles and permissions are the admin's.
- They also say: a record page whose layout has a sidebar rail always gets a timeline (the slot
  element `timeline` under the rail's slot id `timeline`), and the model asks the admin first
  whether to create a timeline for that entity. The left menu shows a menu whose parent is a
  persona's `primaryMenu` as a group heading and never runs its action (only the command palette
  does), so the clickable entries go one level below. Records are not configuration, read the
  entity before writing a record (its field keys are the keys a filter or a sort may use), how an
  update of a record merges with its list exceptions, the content tools work in the default tenant
  and report an answer without a record as an error, there is no delete, and read an app's docs
  with `get_app_docs` before building with its entities or nodes. A field document takes a sent
  list whole.
- Every record page looks the same: a layout groups its fields in `fieldset` elements, never loose
  fields. The first element of the layout root is a `wrapper` with `variant: strip`, the strip of
  key facts, whose slot the form and the display fill with the few most important facts of the
  record. The display's `actions` hold an Edit menu (action `edit` to the form), the form's
  `actions` hold a Show menu (action `display` to the display), by convention `edit_<entity>` and
  `show_<entity>` with `hiddenInLeftSidebar: true`. A view placed in a form or a display (slot
  element `view`) is a view of its own with `disableFilter`, `disableSorting`,
  `disablePagination` and `disableBulkOperations` set in `viewType.<type>.settings`, unless the
  admin asks for a filter, a sorting or a multiple selection. The table header stays. The slot element itself has no such switches. The setup
  prompt has a step that builds such a page.
- A timeline gets its own displays. Each source in `sources.plugins` names the display of its
  entries in `display`; there is no fallback to the entity's `defaultDisplay`, an entry without
  one shows only a placeholder. Such a display is a compact card with the few most important facts
  of the entry. The record-page rules do not apply to it: no strip, no fieldsets, no Edit or Show
  menu, no embedded view, no rail.
- A workflow whose run waits for a person (a node that gives someone a task) gets
  `cancellable: true`, so the person can cancel a run started by mistake, on the phone with a
  swipe. Cancelling ends the whole run, the records it already created stay. It stays off only
  when the admin says so.
- The prompt **`setup`** holds the same rules with the first steps of a build. It takes no
  arguments. The texts are in `src/guidance.ts`.

## Config types

| Type | Schema | Create and update | Delete |
|---|---|---|---|
| bundle, menu, persona, assetType, timeline, workflow | yes | yes | yes |
| entity, form, view, display, dashboard, layout | yes | yes | no |
| field | no, see `list_field_types` | yes | no |
| fieldWidget | no, see `list_widget_types` | yes | yes |
| fieldWidgetType, layoutEmbedded | no | no | no |

The last two columns say which routes the core has. `create_config`, `update_config` and
`delete_config` follow them.

Not served on purpose: app, appInstance, appSettings, list, counter and translation. The installed
apps and their docs are read with `list_apps` and `get_app_docs`.

## Guards on every config tool

- A type that is not in the table above is refused before any call to herp.
- A hid must belong to the type (`Entity.<id>`, for a field `Field__<fieldType>.<id>`) and may
  hold only letters, digits, `_` and `-` around its one dot. It goes into a URL path, so a hid
  like `Entity.1/schema` is refused before any call.

## Development

```sh
pnpm --filter herp-mcp build      # the app reads the package's lib/
pnpm --filter herp-app-mcp-admin test
pnpm --filter herp-app-mcp-admin type-check
```

- `src/configCatalog.ts` is the allow-list. The paths and hid prefixes come from `CONFIG_TYPES`
  in herp-types; what can be done with a type is stated in that file. If the core gets or loses
  a route, change it there.
- For a local run, create `configuration/` yourself (it is gitignored) with a free core-facing
  port and a `server.publicPort` other than the 7100 of the MCP Server app.
- The image is built from the repository root:
  `docker build -f apps/herp-apps/mcp-admin/Dockerfile -t registry.his/herp/mcp-admin:dev .`
