# herp-app-ai

## 0.3.3

### Patch Changes

- Updated dependencies [41f6d5f]
- Updated dependencies [50ed67b]
- Updated dependencies [8fe57e2]
- Updated dependencies [49de800]
  - herp-types@0.5.0
  - herp-app@1.4.2
  - herp-connect@1.3.2

## 0.3.2

### Patch Changes

- Updated dependencies [ebe0118]
  - herp-connect@1.3.1
  - herp-app@1.4.1

## 0.3.1

### Patch Changes

- 🩹 The update to 0.3.x no longer stops with "a writer would take over its file and keep that hid" on the API key. The migration renames the old plain text field before it removes it, because the configuration of an update is checked before its migrations run and that check only knows renames.

## 0.3.0

### Minor Changes

- 2813b6d: ✨ An AI provider has the new switch "Use for the assistant". The assistant answers with the oldest active provider that has it (by creation date). No user can pick another provider or model.
  ⚠️ The app asks for a smaller permission: read on its providers (`Content__ai__aiProvider`) and no longer on everything of the AI bundle. The update shows this in the review.
- 2813b6d: ✨ New route `GET /turns/:turnId/stream?after=n` (server-sent events) beside the poll route; both read the same event log. It sends `: open` at once, one frame per event (`id` is the event's `seq`, `data` the event as JSON), `: keepalive` after 15 seconds of silence, and as its last frame `event: end` when the turn is over or `event: reconnect` after 45 seconds. Both last frames carry `{next}`. Every new stream hands the turn a fresh user token, like a poll.
  The turn client streams through `appFetch` of the host (widget API 1.6.0) and polls on a host without it. It remembers a stream without a first byte in `sessionStorage` under `herp.ai.chat.transport`, and polls from then on until the browser tab is closed.
  🌐 The AI app has German texts: the AI menu and the AI providers. The texts of the palette panel are translated too.
  ⚠️ The assistant only gets tools when the MCP Server app is installed and the user's role may read AI Tasks (`Content__mcp__aiTask`). Take this right away from a role to let the assistant answer it without tools.
  New `config/translation.ai.de.yml`. A spec fails when a label, description, tooltip or enumeration item of the config, or a text of the chat parts, has no German text, and when a German text is no longer used.
- 2813b6d: ✨ The AI app answers questions for the assistant. The answer runs in the app and is read while it is written. Nothing is stored: the browser keeps the conversation for its tab and sends the earlier questions and answers with each follow-up. Tool results and the model's thinking are never sent back.
  ✨ The assistant uses every enabled AI Task of the MCP Server app that the user may read, at most 64, and only tasks that read (search, list, get). Tasks that write do not count against the 64. Without the MCP Server app, or without the right to read AI Tasks, the assistant answers without tools.
  ⚠️ An answer needs herp open in the browser: it ends as stopped about 100 seconds after nothing reads it any more. A restart of the AI app loses running answers.
  The reason of a failed answer is written to the log of the AI app (`chat turn <id> failed: …`).
  ⚠️ A user has at most three running answers. A question has at most 32 000 characters, and a question with its earlier messages at most 64 000. An earlier message over 32 000 characters, such as a very long answer, is shortened to its start and its end, so a follow-up still works. One answer is read by at most four requests at once; one more gets HTTP 429.
  A stop, the five-minute budget and a lost user token end an answer also while it still waits for herp at its start. It always ends and frees its running place. The reads it started (the provider, the AI Tasks, the user's name) end with it.
  ✨ New turn API behind the core's proxy (`/apps/ai-herp-app/api/...`), used by the palette panel: `POST /turns` with `{question, history?}` answers 202 `{turnId}`, then `GET /turns/:turnId?after=n&wait=20` (poll) and `POST /turns/:turnId/stop`. All need the user token, so the app must be granted `actAsUser`.
  `history` is a list of `{role, text}` with `role` `user` or `assistant`. A question over 32 000 characters gets 400. An earlier message over 32 000 characters is shortened: its first 2 000 characters, a `[…]` line, and its end. A question with its (shortened) earlier messages over 64 000 characters gets 413 with `reason` `size`, so the client drops its oldest messages. A refused body takes no running place. The limits are `MAX_TEXT_LENGTH` and `MAX_TURN_CHARACTERS` in `src/chat/turnInput.ts`.
  A turn that ended is dropped after a minute. For an hour after that the 404 of the turn routes says `{reason: "ended", state}`.
  Text the model writes in two steps, or in two blocks, is parted by a `text` event with a blank line.
  A poll answers `{events, next, done}`. An event is `{seq, type}` with type `text`, `reasoning`, `tool` (`callId`, `title`, `state`), `error` (`message`) or `done` (`state`: done, stopped, error). `done` is always the last event.
  There is no chat widget and no conversation entity. The turn client, the event reducer, the turn keeper and the message rendering in `src/widgets/chat/` now make the palette panel.
  `connectMcpTools` now also returns `titles` (tool name to title) and fails with the typed `McpAppMissing` when the MCP Server app is not there. It takes an optional `{ signal }` that ends `initialize` and the tool list. Each request runs on a signal of its own that follows the caller's and lets go of it when the request ends, so a finished run leaves nothing on a long-lived signal. `fastify` is a direct dependency of the app.
- 2813b6d: ✨ The follow-up field of the assistant has one round button at its end: send, and stop while an answer runs. "New question" is a small button at the top right of the panel.
  ✨ Ask the assistant from the search palette. Press Cmd+K, type a question and choose "Ask the assistant: …". The answer streams into the palette, with one line per tool it uses and a Stop button. Ask a follow-up in the field below the answer. "New question" stops a running answer, starts over and keeps the panel open for the next question.
  ✨ Records the assistant names in its answer are links. A click opens the record in a new herp tab and closes the palette, and Cmd+K brings the conversation back. An answer goes on while the palette is closed, and a dot on the search field says when it is done.
  ✨ `/ask` opens the conversation of the tab again without sending anything, `/ask some text` asks at once. While the tab has a conversation, the empty palette shows "Continue: <last question>" at the top.
  ✨ "Ask the assistant: <text>" from a normal search starts a new conversation (the old one goes, as with "New question"). `/ask <text>` follows up on the conversation of the tab; `/ask` alone and "Continue: …" open it without sending anything.
  The conversation lives in the browser tab: a reload keeps it, closing the tab removes it. A `/ask` question while a conversation is open is a follow-up of it; while an answer still runs, it waits (one line in the panel says so) and goes out when that answer is done, also after the panel was reopened or the tab reloaded. Once a question went out, the follow-up field is empty; a question that could not go out (too long, refused) goes back into it. A long conversation leaves out its oldest messages and says so. A question over 32 000 characters is not sent; the panel says so and keeps the text to shorten it.
  "New question" stops only the answers this browser tab started. A duplicated tab never stops the answer of the tab it was copied from.
  ⚠️ Users see "Ask the assistant" only with the read right on the AI app (List apps, which a role may limit to some apps). Grant it to the roles that should use the assistant.
  Without an active provider with "Use for the assistant" the panel says that the assistant is not set up yet. It also says in its own words when three answers already run or the conversation is too long.
  The assistant's instructions ask the model to write the hid of every record it names, in backticks, so the panel can link it.
  The app registers the palette entry `ask` with the command `ask` with `app.paletteEntry(...)` and serves the panel bundle `widgets/palette.js` (built by `vite.widgets.config.ts`, part of `build`; `dev:widgets` rebuilds on change). The panel talks to the app only through the host's `appFetch`.
  The panel keeps the conversation in `sessionStorage` under `herp.ai.palette.conversation`, without the model's thinking. A running answer is read by the panel while it is mounted, also while the palette is closed, and by the page's turn keeper after the panel was closed; the keeper writes what it reads into the tab's storage, and the next panel reads on from there.
  Follow-ups send only questions and answer texts. The panel drops the oldest messages so that the question and the rest stay under the app's limits (`MAX_TEXT_LENGTH`, `MAX_TURN_CHARACTERS` from `src/chat/turnInput.ts`).
  A start belongs to the page, not to the panel that sent it: when it comes back after its panel closed it lands in the next panel or in the tab's storage (only its own result), and it is stopped when its question is gone.
  Component specs of the panel run in jsdom (`*.spec.tsx`). New devDependencies: `react-dom`, `@types/react-dom`, `jest-environment-jsdom`, `@vitejs/plugin-react`; `markdown-to-jsx` is at least 7.7.
  An `error` event of a turn may carry `reason: "provider"` when no assistant provider is set up. `loadAssistantProvider` then fails with the typed `NoAssistantProvider`.
- 2813b6d: 🔒 A provider's API key is a secret field. herp keeps it encrypted in its secret store, never in the record; a read, a workflow or a job shows only whether a key is set. Only the AI app reads the value, each time it asks the provider and only when a key is stored.
  ⚠️ The update removes the old plain text keys from the providers, so no key stays in a record. **Enter each provider's API key again** after the update.
  ⚠️ Providers belong to the installation, not to a tenant (`disableTenantScope`): every tenant and every workflow sees the same providers, and the AI Prompt node and the assistant no longer look in a tenant first. The update removes the tenant the providers were stored with.
  The migration `0001__provider-key-secret-one-provider-set` (0.3.0) removes `providerApiKey` and `tenant` from the provider records, like email 0.4.0; the update then links the secret field under the same key.
  The field `providerApiKey` is now `Field__secret.6b109cfb29fb9e2dac0e33d2` (the string field `Field__string.6ae1ccbb858a8b1435b58f94` is gone). `readProvider` reads the key with `revealSecret(hid, ["providerApiKey"])` of the app's own connector; a plain text value in a record is never used.

### Patch Changes

- 2813b6d: 🩹 The last allowed step of the AI Prompt node and of an assistant answer offers the model no tools, so it answers in text. Before, tools of the last step still ran and their results were thrown away. A model that still calls a tool there fails as before, naming how often it called each tool, and the tool does not run.
  🩹 When the node's five-minute budget ends, or an assistant answer is stopped, runs out of time or loses its token, a tool call in flight is aborted down to its HTTP call. Before, it ran to its end. A write that herp already received still happens.
  `toolLoop` sets `prepareStep` with tool choice `none` on the last step. The tools stay declared, as a provider may refuse tool blocks in the history of a call without tools. A tool call there anyway is a `ToolChoiceViolationError` of the AI SDK; `isLastTurnToolCall` tells it apart, and both loops turn it into their step limit message.
  `RestMcpTransport` still sends no cancel, since the stateless route cannot match it. A cancel aborts the POST of the request it names, and `close` aborts every POST in flight. `IMcpApi.post` takes `{ signal }` as a third argument. The node's `connectTools` gets the budget's signal.
- Updated dependencies [3a647fd]
- Updated dependencies [a0aa87c]
- Updated dependencies [13489d2]
- Updated dependencies [21a928d]
- Updated dependencies [1a6e4a2]
- Updated dependencies [f57bceb]
- Updated dependencies [716faa0]
- Updated dependencies [b9940c2]
- Updated dependencies [96e148c]
- Updated dependencies [a681616]
- Updated dependencies [36fde33]
- Updated dependencies [1c7de18]
- Updated dependencies [89c0f20]
  - herp-types@0.4.0
  - herp-app@1.4.0
  - herp-connect@1.3.0

## 0.2.6

### Patch Changes

- Updated dependencies [9c4d422]
- Updated dependencies [e1e7186]
- Updated dependencies [f38cdaf]
- Updated dependencies [ced843b]
- Updated dependencies [203d5b2]
  - herp-types@0.3.0
  - herp-connect@1.2.3
  - herp-app@1.3.3

## 0.2.5

### Patch Changes

- 1933813: 🩹 The output schema of an AI step lists the keys of a choice field with their labels again with herp 0.14.0 or newer. That core gives the items as documents, and the schema showed "[object Object]" instead of the label. It now reads the label in both shapes, so it also works with an older core.
- Updated dependencies [8c139d1]
- Updated dependencies [1933813]
- Updated dependencies [75a2814]
- Updated dependencies [92f9773]
- Updated dependencies [75a2814]
- Updated dependencies [6759d10]
  - herp-types@0.2.0
  - herp-app@1.3.2
  - herp-connect@1.2.2

## 0.2.4

### Patch Changes

- Updated dependencies [9395f38]
  - herp-types@0.1.1
  - herp-app@1.3.1
  - herp-connect@1.2.1

## 0.2.3

### Patch Changes

- Updated dependencies [61e0081]
- Updated dependencies [a5885f0]
- Updated dependencies [a5885f0]
- Updated dependencies [66a8734]
- Updated dependencies [a5885f0]
- Updated dependencies [a5885f0]
- Updated dependencies [a5885f0]
- Updated dependencies [5cee604]
- Updated dependencies [3cbb3ea]
- Updated dependencies [3cbb3ea]
  - herp-types@0.1.0
  - herp-app@1.3.0
  - herp-connect@1.2.0

## 0.2.2

### Patch Changes

- Updated dependencies
  - herp-app@1.2.0

## 0.2.1

### Patch Changes

- Updated dependencies [3932320]
- Updated dependencies [1eb8903]
- Updated dependencies [eebd112]
- Updated dependencies [eebd112]
- Updated dependencies [3932320]
- Updated dependencies [6d05389]
  - herp-app@1.1.0
  - herp-connect@1.1.0
  - herp-types@0.0.2
