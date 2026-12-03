---
"herp-app-ai": minor
---

dev: ✨ New route `GET /turns/:turnId/stream?after=n` (server-sent events) beside the poll route; both read the same event log. It sends `: open` at once, one frame per event (`id` is the event's `seq`, `data` the event as JSON), `: keepalive` after 15 seconds of silence, and as its last frame `event: end` when the turn is over or `event: reconnect` after 45 seconds. Both last frames carry `{next}`. Every new stream hands the turn a fresh user token, like a poll.
dev: The turn client streams through `appFetch` of the host (widget API 1.6.0) and polls on a host without it. It remembers a stream without a first byte in `sessionStorage` under `herp.ai.chat.transport`, and polls from then on until the browser tab is closed.
user: 🌐 The AI app has German texts: the AI menu and the AI providers. The texts of the palette panel are translated too.
admin: ⚠️ The assistant only gets tools when the MCP Server app is installed and the user's role may read AI Tasks (`Content__mcp__aiTask`). Take this right away from a role to let the assistant answer it without tools.
dev: New `config/translation.ai.de.yml`. A spec fails when a label, description, tooltip or enumeration item of the config, or a text of the chat parts, has no German text, and when a German text is no longer used.
