---
"herp-app-mcp": minor
---

admin: ✨ AI Tasks have a new kind "Workflow". Its tool starts a workflow through its manual trigger with the execute right of the caller. Pick the workflow, the Trigger when the workflow has more than one manual trigger, and the Input Keys the model may set as trigger data.
admin: ⚠️ A workflow tool answers the job id only. It does not wait for the job and does not return its result.
admin: ⚠️ Workflow tasks are offered to outside MCP clients on the MCP endpoint (POST /mcp) only. The AI chat inside herp does not get them yet, also when the task is selected there.
admin: ⚠️ Target Bundle and Target Entity are no longer required in the AI Task form, because a workflow task has none. A search, list, get or create task without them is still left out, with a warning in the log of the app.
admin: ⚠️ An Input Key must be letters, digits, "_" and "-" and start with a letter or "_". A task with another key or a reserved name like "constructor" is left out, with a warning in the log of the app.
dev: The stored block of a workflow task is `kind: { workflow: { workflow: "Workflow.<hex>", trigger?: "...", inputFields?: [...] } }`.
dev: A workflow tool posts `/workflows/<hid>/trigger` with `{ source: "manual", trigger?, data }` and answers `{ jobId }`. A dropped start is a tool error. The tool has `readOnlyHint: false`. Its input schema is strict, so a call with a key that is no Input Key is refused and starts nothing. A tool without Input Keys also runs when the call has no `arguments`.
dev: A tool list that hides tasks probes a workflow task with `GET /workflows/<hid>/trigger-info?source=manual`. A Trigger Key is encoded as the URL of the call encodes it (an apostrophe as `%27`), so the signed path is the sent one. The task is hidden on a refusal, a missing trigger or a disabled workflow.
