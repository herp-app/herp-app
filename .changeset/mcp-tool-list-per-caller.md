---
"herp-app-mcp": minor
---

admin: ✨ The tool list on the MCP endpoint (POST /mcp) now shows only the tasks the user of the api key may use. A task is hidden when the user may not read its target entity, or may not start its workflow.
admin: ⚠️ A tool list with a wrong api key or secret now answers 401 as soon as one AI Task is enabled. Before it answered the full list and only the tool call failed.
admin: ⚠️ Each tool list sends one read request per target entity and one per workflow to herp. A hidden task writes a 403 entry in the system log.
dev: `visibleTaskHids(tasks, connector, caller)` takes `"user"` or `"key"` as third argument. It only chooses the text of a refusal. `UserTokenRefused` is now `CallerRefused`.
dev: `isToolsList` is exported from `mcpRoutes.ts` and also finds a `tools/list` inside a batch.
dev: Tool calls on POST /mcp are not probed. The rights of the caller in herp decide every run.
