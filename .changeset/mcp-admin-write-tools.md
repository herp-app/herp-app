---
"herp-app-mcp-admin": patch
---

admin: ✨ MCP Admin can build configuration: `create_config`, `update_config` and `delete_config`. The role of the caller's api key decides per type. Delete exists only for the types herp can delete (bundle, menu, persona, assetType, timeline, workflow, fieldWidget).
admin: Two updates are refused because they would touch stored values: an entity update that takes a field out of the entity, and a field update that changes the field type. Do these in herp yourself.
admin: An entity update that sends `fields` must send the full map, every stored key with its hid. A map that leaves a stored key out is refused, the error names the missing keys.
admin: A new field goes into an entity under a key equal to its own name. Another key is refused, because herp would write a second, incomplete file of the field.
admin: An entity is created without fields, then gets them with `update_config`. `create_config` refuses fields on an entity (system fields aside): herp does not write them into the new entity's config file, so they would be gone after a restart.
admin: An update that changes the name or the bundle of a document is refused too. herp has no rename on an update, the running system and the yml files would hold different names.
admin: A bundle is deleted only when it is empty. The tools refuse a bundle that still holds documents or that an installed app uses.
admin: A write changes the yml files of the configuration and cannot be undone from the tools. Keep the configuration in git.
admin: The server gives the model its rules as instructions and as the prompt `setup` (in Claude Code `/mcp__herp-admin__setup`).
admin: The rules make every record page the model builds look the same: fields in fieldsets, a strip of key facts at the top, and an Edit button on the display and a Show button on the form to switch between them.
admin: A view placed in a form or a display gets a view of its own, without the filter, the sorting, the paging and the multiple selection (`disableFilter`, `disableSorting`, `disablePagination`, `disableBulkOperations`), unless you ask for them. The table header stays.
admin: A timeline gets its own displays: the model makes a compact card for each source of the timeline, with only the most important facts of an entry, and names it in `sources.plugins[].display`. The record-page rules (strip, fieldsets, Edit and Show) do not apply to it.
dev: `src/writeTools.ts` holds the write tools and their guards. An update with `name`, `bundle`, `fields` (entity) or `fieldType` (field) reads the stored document past the cache first, once. A bundle delete reads the list of every catalog type and `/apps` first.
dev: The entity guard refuses an update whose `fields` leaves a stored key out (system fields aside), sends one as null or with another field: `EntityService.updateEntity` takes out every stored field missing from the map it gets. A field hid that is new in the entity is read (`GET /fields/<hid>`, past the cache) and must sit under its own name, since herp links it under the key and writes a second field file for another key. `EntityService.createEntity` writes a new entity with an empty fields map (entityFiles.ts), so the create guard refuses every non-system field key before any call. The guidance and the tool descriptions state these rules. `__migration`, a reserved key, a name outside `[a-zA-Z0-9_-]+` and a `_hid` on create are refused before any call.
dev: `src/guidance.ts` holds `SERVER_INSTRUCTIONS` and the prompt `setup`. `introspectionTools.ts` exports `entryOf`, `documentPathOf`, `recordOf`, `answer` and `typeParameter` for the write tools.
dev: The changeset is a patch so the first release stays 1.0.x; `releases/1.0.0.md` already describes the write tools and the guidance.
admin: The guidance saves a view before the form and the display that embed it (order: bundle, field, entity, layout, view, form, display, menu, workflow).
