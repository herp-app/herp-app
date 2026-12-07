---
"herp-app-ai": patch
---

admin: 🩹 The last allowed step of the AI Prompt node and of an assistant answer offers the model no tools, so it answers in text. Before, tools of the last step still ran and their results were thrown away. A model that still calls a tool there fails as before, naming how often it called each tool, and the tool does not run.
admin: 🩹 When the node's five-minute budget ends, or an assistant answer is stopped, runs out of time or loses its token, a tool call in flight is aborted down to its HTTP call. Before, it ran to its end. A write that herp already received still happens.
dev: `toolLoop` sets `prepareStep` with tool choice `none` on the last step. The tools stay declared, as a provider may refuse tool blocks in the history of a call without tools. A tool call there anyway is a `ToolChoiceViolationError` of the AI SDK; `isLastTurnToolCall` tells it apart, and both loops turn it into their step limit message.
dev: `RestMcpTransport` still sends no cancel, since the stateless route cannot match it. A cancel aborts the POST of the request it names, and `close` aborts every POST in flight. `IMcpApi.post` takes `{ signal }` as a third argument. The node's `connectTools` gets the budget's signal.
