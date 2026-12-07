---
"herp-app-mcp": minor
---

admin: ✨ AI Tasks have a new kind "Create". Its tool creates one record of the target entity with the rights of the caller. Pick the Input Fields the model may set. Text, number, yes/no, date, day (dateOnly), single reference and enumeration fields can be set, and the list offers only fields of these types. A stored field of another type is left out. The system fields (created by, created at, updated by, updated at, deleted) are still in the list but never become a parameter, herp sets them itself. A call that names another field is refused and creates nothing.
admin: ⚠️ Create tasks are offered to outside MCP clients on the MCP endpoint (POST /mcp) only. The AI chat inside herp does not get them yet, also when the task is selected there.
admin: 🩹 When herp refuses a tool call, the tool error now holds the reason of herp, for example a missing required field. Before it said only "Request failed with status code 400".
admin: ⚠️ Every refused create call writes an error to the system log of herp.
dev: Tools carry MCP annotations. Search, list and get have `readOnlyHint: true`, create has `readOnlyHint: false` and `destructiveHint: false`.
dev: A tool error for a failed herp call starts with `Error: herp answered HTTP <status>` and adds `message`, `errorText`, `path` and `reason` of the response body. The failed call itself is never passed on.
dev: The stored block of a create task is `kind: { create: { inputFields: [...] } }`.
