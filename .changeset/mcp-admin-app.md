---
"herp-app-mcp-admin": patch
---

admin: ✨ New app MCP Admin (`mcp-admin.herp.app`). It gives an administrator's MCP client, for example Claude Code, tools for the herp configuration. The read tools give the config types, the documents of a type, one document, the schema of a type, the field types, the field widget types, the layout element schemas (`get_layout_element_schemas`) and the workflow node types. A node type row shows `container` (a loop) and `alwaysSuspends` (cannot sit inside a loop).
admin: The endpoint is POST /mcp on the app's ingress port 7100, with the caller's api key headers. Publish the port in the app's ports. The key travels in clear text on plain http, so use localhost or put TLS in front.
admin: The app asks for no permission. Every tool runs with the rights of the caller's api key.
dev: `src/configCatalog.ts` is the allow-list of config types. Paths and hid prefixes come from `CONFIG_TYPES`, what can be done with a type is stated there. app, appInstance, appSettings, list, counter and translation are left out.
dev: `list_config` reads the whole list and filters by bundle and pages in the app. It takes a bare array and `{ data, length }`.
dev: The app starts at 1.0.0 with a hand-written `releases/1.0.0.md`. This changeset and the one of `herp-mcp` make the first release cut 1.0.1.
dev: The guidance says where the parts of a layout and the slot elements are described, that loops nest three levels deep, and that a menu trigger with an entity is an action of the records of that entity.
