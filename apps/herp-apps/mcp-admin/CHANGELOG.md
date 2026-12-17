# herp-app-mcp-admin

## 1.0.3

### Patch Changes

- Updated dependencies [41f6d5f]
- Updated dependencies [50ed67b]
- Updated dependencies [8fe57e2]
- Updated dependencies [49de800]
  - herp-types@0.5.0
  - herp-app@1.4.2
  - herp-connect@1.3.2
  - herp-mcp@1.0.3

## 1.0.2

### Patch Changes

- Updated dependencies [ebe0118]
  - herp-connect@1.3.1
  - herp-app@1.4.1
  - herp-mcp@1.0.2

## 1.0.1

### Patch Changes

- 29546ba: ✨ New app MCP Admin (`mcp-admin.herp.app`). It gives an administrator's MCP client, for example Claude Code, tools for the herp configuration. The read tools give the config types, the documents of a type, one document, the schema of a type, the field types, the field widget types, the layout element schemas (`get_layout_element_schemas`) and the workflow node types. A node type row shows `container` (a loop) and `alwaysSuspends` (cannot sit inside a loop).
  The endpoint is POST /mcp on the app's ingress port 7100, with the caller's api key headers. Publish the port in the app's ports. The key travels in clear text on plain http, so use localhost or put TLS in front.
  The app asks for no permission. Every tool runs with the rights of the caller's api key.
  `src/configCatalog.ts` is the allow-list of config types. Paths and hid prefixes come from `CONFIG_TYPES`, what can be done with a type is stated there. app, appInstance, appSettings, list, counter and translation are left out.
  `list_config` reads the whole list and filters by bundle and pages in the app. It takes a bare array and `{ data, length }`.
  The app starts at 1.0.0 with a hand-written `releases/1.0.0.md`. This changeset and the one of `herp-mcp` make the first release cut 1.0.1.
  The guidance says where the parts of a layout and the slot elements are described, that loops nest three levels deep, and that a menu trigger with an entity is an action of the records of that entity.
- 29546ba: ✨ MCP Admin can read and write records: `list_content`, `get_content`, `create_content` and `update_content`. There is no tool to delete a record, on purpose. The role of the caller's api key decides per entity. They work in the default tenant.
  `list_content` filters by exact values and shows 20 rows by default, at most 100. When not all matches are shown, a note tells the model to filter more exactly instead of paging.
  `list_content` reads the entity first when it gets a filter or a sort, and refuses a key that is no field of the entity with the list of valid keys, since herp would ignore it. `deleted`, `tenant` and `_id` are never filter or sort keys.
  A read or a write that comes back without a record is an error, not a success. herp answers that way for a record of another tenant or one the caller may not see.
  An update of a record merges like herp does. A key left out keeps its value, a key sent as null is emptied, a document or map merges entry by entry, and a sent list sets the length while each item merges with the stored item at the same position. The tool names the exceptions: lists with item ids, lists that replace their items, and a list inside a map entry, which never gets shorter. So `update_content` is marked destructive.
  ✨ `list_apps` lists the installed apps with whether docs can be expected, and `get_app_docs` reads an app's readme, its docs pages or one page. Images are left out of the answer. Both need the permission to read App.
  The guidance tells the model that records are not configuration, to read the entity before writing a record, that there is no delete, and to read an app's docs before building with it.
  The guidance also says that a record page with a sidebar rail always gets a timeline (ask the admin before creating one), and that the left menu shows a menu right below a persona's primary menu as a group heading and never runs its action. The config update rule now says that a field document takes a sent list whole.
  The guidance says that a workflow whose run waits for a person gets `cancellable: true`, so the person can cancel a run started by mistake. It stays off only when the admin says so.
  `src/contentTools.ts` holds the content tools and their guards: plain bundle and entity names, a content hid of the shape `Content__<bundle>__<entity>.<24 hex>` that stays in its path segment, no reserved key at any depth, no system field as input. A filter or sort key is checked against `GET /entities/<bundle>/<entity>`, and an answer that is no record with a `_hid` is refused.
  The merge rule comes from `ContentResolver.updateContent` (`schema.build` onto the stored record), `Schema.build`, `FieldDocument`, `FieldKeyValue` (lodash `merge` per entry) and `FieldMultiple` (`stableItemIds`, `updateItems: "replace"`). The record is then replaced as a whole. The text lives in `CONTENT_UPDATE_RULE`, which the tool and the guidance share.
  `src/appDocsTools.ts` reads `GET /apps` and `GET /apps/<hid>/docs`. The app is found in the list by name or hid first, and the images of the docs answer are never passed on. A managed app expects docs when it has a container or an image, as the core reads them through either.
- 29546ba: ✨ MCP Admin can build configuration: `create_config`, `update_config` and `delete_config`. The role of the caller's api key decides per type. Delete exists only for the types herp can delete (bundle, menu, persona, assetType, timeline, workflow, fieldWidget).
  Two updates are refused because they would touch stored values: an entity update that takes a field out of the entity, and a field update that changes the field type. Do these in herp yourself.
  An entity update that sends `fields` must send the full map, every stored key with its hid. A map that leaves a stored key out is refused, the error names the missing keys.
  A new field goes into an entity under a key equal to its own name. Another key is refused, because herp would write a second, incomplete file of the field.
  An entity is created without fields, then gets them with `update_config`. `create_config` refuses fields on an entity (system fields aside): herp does not write them into the new entity's config file, so they would be gone after a restart.
  An update that changes the name or the bundle of a document is refused too. herp has no rename on an update, the running system and the yml files would hold different names.
  A bundle is deleted only when it is empty. The tools refuse a bundle that still holds documents or that an installed app uses.
  A write changes the yml files of the configuration and cannot be undone from the tools. Keep the configuration in git.
  The server gives the model its rules as instructions and as the prompt `setup` (in Claude Code `/mcp__herp-admin__setup`).
  The rules make every record page the model builds look the same: fields in fieldsets, a strip of key facts at the top, and an Edit button on the display and a Show button on the form to switch between them.
  A view placed in a form or a display gets a view of its own, without the filter, the sorting, the paging and the multiple selection (`disableFilter`, `disableSorting`, `disablePagination`, `disableBulkOperations`), unless you ask for them. The table header stays.
  A timeline gets its own displays: the model makes a compact card for each source of the timeline, with only the most important facts of an entry, and names it in `sources.plugins[].display`. The record-page rules (strip, fieldsets, Edit and Show) do not apply to it.
  `src/writeTools.ts` holds the write tools and their guards. An update with `name`, `bundle`, `fields` (entity) or `fieldType` (field) reads the stored document past the cache first, once. A bundle delete reads the list of every catalog type and `/apps` first.
  The entity guard refuses an update whose `fields` leaves a stored key out (system fields aside), sends one as null or with another field: `EntityService.updateEntity` takes out every stored field missing from the map it gets. A field hid that is new in the entity is read (`GET /fields/<hid>`, past the cache) and must sit under its own name, since herp links it under the key and writes a second field file for another key. `EntityService.createEntity` writes a new entity with an empty fields map (entityFiles.ts), so the create guard refuses every non-system field key before any call. The guidance and the tool descriptions state these rules. `__migration`, a reserved key, a name outside `[a-zA-Z0-9_-]+` and a `_hid` on create are refused before any call.
  `src/guidance.ts` holds `SERVER_INSTRUCTIONS` and the prompt `setup`. `introspectionTools.ts` exports `entryOf`, `documentPathOf`, `recordOf`, `answer` and `typeParameter` for the write tools.
  The changeset is a patch so the first release stays 1.0.x; `releases/1.0.0.md` already describes the write tools and the guidance.
  The guidance saves a view before the form and the display that embed it (order: bundle, field, entity, layout, view, form, display, menu, workflow).
- Updated dependencies [3a647fd]
- Updated dependencies [a0aa87c]
- Updated dependencies [13489d2]
- Updated dependencies [21a928d]
- Updated dependencies [1a6e4a2]
- Updated dependencies [f57bceb]
- Updated dependencies [1ffa0b5]
- Updated dependencies [716faa0]
- Updated dependencies [b9940c2]
- Updated dependencies [1ffa0b5]
- Updated dependencies [96e148c]
- Updated dependencies [a681616]
- Updated dependencies [36fde33]
- Updated dependencies [1c7de18]
- Updated dependencies [89c0f20]
  - herp-types@0.4.0
  - herp-app@1.4.0
  - herp-connect@1.3.0
  - herp-mcp@1.0.1
