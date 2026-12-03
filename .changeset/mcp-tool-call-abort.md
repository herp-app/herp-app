---
"herp-mcp": patch
"herp-app-mcp": patch
---

admin: 🩹 A tool call that the caller cancels, or whose caller goes away, now aborts its requests to herp. Before, the tool ran to its end. A create or workflow start that herp already received still happens: the abort cannot undo it.
admin: The abort also arrives through the core's app proxy (`POST /api/mcp`, used by the AI app), with a core of this release.
dev: 🩹 `handleMcpRequest` closes the server when the response closes, not the request. Node closes the request as soon as its body is read, so a fast server build could end the exchange before it ran ("Session not found"), and a caller that went away later was never noticed.
admin: 🩹 A caller that goes away before the tool starts (while the app still loads and checks its tasks) gets no tool run at all, on `/mcp` and on `/api/mcp`.
dev: `POST /api/mcp` aborts the exchange when its caller goes away: the server closes, which aborts the signal of a running tool, and the route answers 499 to nobody. Every tool passes the signal of its call to its core calls (`runSearchTask`, `runListTask`, `runGetTask`, `runCreateTask` and `runWorkflowTask` take an optional `signal`).
