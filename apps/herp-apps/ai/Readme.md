# AI app

Connects LLM providers to herp. Workflows ask a model through the node **AI Prompt** and get its answer
back as a **validated object** that downstream nodes read like any other node output. The app also
runs the **assistant's turns**: a question, answered by a model that can look things up with the AI
Tasks of the MCP Server app. Users ask it in the search palette (Cmd+K), see "The assistant in Cmd+K"
below. Concept and plan: `notes/roadmap/2026-finish/ai/AI_APPS_PLAN.md`,
`notes/done/ai/HERP_AI_IMPLEMENTATION_PLAN.md`, `notes/roadmap/2026-finish/ai/AI_CMDK_ASK_PLAN.md`.

**The API key is a secret field.** herp keeps it encrypted in its secret store, never in the
record: a read, a workflow or a job context shows only whether a key is set, and the form does not
show it again. Only the AI app reads the value (`revealSecret`, which only the app that owns the
entity may call), each time it asks the provider, and only when a key is stored, so a local server
without a key needs no such read.

**One set of providers per installation.** The provider entity has no tenant
(`disableTenantScope`): every job and every tenant sees the same providers, and the app can read the
key of each.

**Updating from 0.2.x.** The update to 0.3.0 removes the old plain text keys from the provider
records (migration `migrations/0001__provider-key-secret-one-provider-set.migration.yml`) and the
tenant they were stored with. **Enter each provider's API key again** after the update. Providers
of all tenants then form the one set.

## Providers

Setup → AI → AI providers. A provider names its protocol, its address, its key and a default model:

| Protocol | Covers | Base URL |
|---|---|---|
| OpenAI compatible | LM Studio, Ollama, OpenRouter, Groq, DeepSeek, vLLM, … | required, e.g. `http://localhost:1234/v1` |
| Anthropic | Claude | empty = the official address |
| OpenAI | GPT | empty = the official address |

LM Studio on the host, seen from the app's container: `http://host.docker.internal:1234/v1`, no key.

## The node "AI Prompt"

```
trigger → fetch (the record) → AI Prompt → update / create / if …
```

- **Settings:** the provider, a model (empty = the provider's default), the **output schema** (the
  field designer; field descriptions tell the model what to put in), **Thinking** (how much the model
  thinks before it answers: Off, Low, Medium or High; empty = the model's default), temperature, max.
  answer tokens, **Tools** (AI Tasks of the MCP Server app, one per row), **Max. steps** (model turns
  with tools, the final answer included; 2 to 20, empty = 5).
- **Inputs:** the prompt and the instructions (multi-line, with pills), the data the prompt is about
  (appended to the prompt as JSON).
- **Outputs:** `result` (the validated object, or the text without an output schema), `text` (the raw
  answer), `model`, `usage` (tokens). Downstream nodes read a field of the answer as
  `{{context(nodes:/<nodeId>/result/<field>;)}}`.

The schema always goes into the instructions (small local models need it). With Thinking Off the
provider also enforces it as structured output where it supports that. Every answer is checked against
the schema; `null` in an optional field counts as left out. An answer that does not match gets one
repair round with the errors; a second miss fails the node with the reason.

**Tools.** The model can call the selected AI Tasks over several turns, and still ends with the validated
answer. They run as the user the job runs as, with that user's data rights; the provider stays on the
app's own key. The node fails before any model call when herp sends no user token (the app may not act
as the user, or the job runs as nobody or as an app's service user), or when none of its tools can be
used: the job's user may not read their targets, or the tasks are disabled, deleted, without a kind,
lists without filter fields, or have a target the MCP Server app cannot name (its log says which). Model providers refuse tool names other than letters, digits,
`_` and `-` (at most 64): such a task is left out, and when that leaves none the node fails with the
names. The last of the **Max. steps** offers the model no tools, so it answers in text and no tool runs
whose result would be thrown away. A model that still calls a tool there fails the node too, naming how often it called
each tool, and so does a text answer the provider cut off after the tools (finish reason length, content filter or error) when there is no
output schema; with one, the check against the schema catches it. While tools run the provider does
not enforce the format, because that would leave no room for a tool call: with Thinking Off, only the
repair round is enforced. Without selected tools the node makes no MCP call and needs neither a token
nor the MCP Server app.

Whoever may write AI Tasks or AI Providers decides what jobs read as their user, so a person with fewer rights can reach the data of a person with more: restrict writing these records if your roles differ.

Record text in the prompt or its data can steer the selected tools (prompt injection), so choose tasks
as narrow as the least trusted author of that text. Tool data in `text` and `result` is stored with the
job, so anyone who can see the Runs tab can read it.

**Tenant.** Providers have no tenant: a workflow of any tenant reads the same provider. **Nothing is kept between runs** — every run
reads its provider and builds its model afresh, so no run sees another one's state.

The node runs synchronously with a five-minute budget: a failed answer must fail the node with its
reason, which the engine's async channel cannot report. When the budget ends, a tool call in flight
is aborted down to its HTTP call, but a write (create or workflow start) that herp already received
still happens: an abort cannot undo it.

## The assistant in Cmd+K

1. Press Cmd+K (Ctrl+K), type a question and press Enter: **Ask the assistant: …** is the first row.
   The entry has weight 500, so it lists above navigation (400) and records (300); only a calculator
   result (900), or an entry of another app with a higher weight, stays above it. The chip **Apps**
   lists only the rows of apps; it and the type chips exclude each other. This starts a **new
   conversation**: the one before goes, as with **New question**. To ask a follow-up of the open
   conversation from the palette, type `/ask since when?` (`/as …` and `/ASK …` work too): only
   commands are listed then. `/` alone lists the commands.
2. The palette stays open and the answer streams in: its text, one line per tool the assistant
   uses.
3. Records the answer names are links (an icon with the entity's name, the hid on hover). A click
   opens the record in a new herp tab and closes the palette; Cmd+K brings the conversation back.
4. Ask a follow-up in the field below the answer; the round button at its end sends, and while an
   answer runs it is the Stop button. The small **New question** button at the top right of the
   panel stops a running answer, forgets the conversation and keeps the panel open, empty, with the
   caret in the field. A failed answer offers **Try again** right at that answer.
5. Close the palette (Esc) and the conversation stays; a running answer goes on. When it is done
   while the palette is closed, a dot on the search field says so. Within 5 minutes of closing the
   palette, Cmd+K shows the conversation again with the caret in the follow-up field. Later, Cmd+K
   opens an empty search, and the conversation stays reachable through the row **Continue: …**.
6. After going back to the search, after a reload, or 5 minutes after the palette was closed, the
   empty palette shows **Continue: <last question>** at the top, and `/ask` alone does the same:
   both open the conversation without sending anything.

**Who sees it.** The entry shows for users with the read right on the AI app: **List apps** on the
role, which an admin may limit to single apps. Users without it see no entry, so an admin grants it
to the roles that should use the assistant.

**One conversation per browser tab.** The panel keeps it in the tab's `sessionStorage`
(`herp.ai.palette.conversation`): a reload keeps it, closing the tab removes it, and nothing is stored
on the server. A `/ask` question while a conversation is open goes out as a follow-up of it (a
question from a normal search starts a new one); while an answer of it still runs, it waits, shown in one line below the answer, and goes
out when that answer is done, also after the panel was closed and opened again or the tab reloaded.
Once a question went out, the follow-up field is empty; a question that could not go out (too long, refused) goes back into it. **New question** drops a waiting question, and so does a question from a
normal search, which never sends it. Back to the search
(the arrow in the palette) unmounts the panel, but the conversation stays in the tab and a running
answer is read on in the background. `/ask <text>` then follows up on it, and `/ask` alone or the
row **Continue: …** opens it again; **Ask the assistant: …** from a normal search starts a new
conversation. A question still
being sent when the panel closes lands in the next panel, or in the tab's storage. **New question**
stops only the answers this page load started: a duplicated browser tab copies the conversation, and
then neither tab stops the other's answer (an answer nobody reads ends by itself after about 100
seconds).

**What a follow-up sends.** The earlier questions and answer texts, never the tool results or the
model's thinking. There is no fixed number of messages: the panel drops the oldest ones so that the
question and the rest stay under the limits below, and says so in one line above the question.

**When it cannot answer.** Without a provider for the assistant, the panel says that the assistant is
not set up yet. With three answers running, or a conversation that is still too long, it says that in
its own words. A question over 32 000 characters is not sent: the panel says so and puts the text back
into the field to be shortened. A question the app refuses (400) offers no other try. Other failures
show the app's reason, with **Try again**. An answer you stopped sets no dot.

## The assistant

A turn answers one question. The browser keeps the conversation for its tab and sends the earlier
questions and answer texts with each follow-up. **Nothing is stored on the server**: no conversation
record, no history. Tool results and the model's thinking are never sent back; the model calls a tool
again when it needs its data.

- **Provider.** The oldest active provider (by creation date) with **Use for the assistant**, of the
  one set of the installation, with its default model. A user cannot name another provider or model. The
  provider is read with the app's own key.
- **Tools.** Every enabled AI Task of the MCP Server app that the user may read, at most 64, and only
  tasks that read (search, list, get). They run as the user, with that user's data rights. Without
  the MCP Server app, or without read on `Content__mcp__aiTask`, the assistant answers without tools.
- **What the model gets.** The instructions, the earlier messages as plain user and assistant
  messages, then the question. Empty messages are left out, messages of one role that follow each
  other are joined, and answers before the first question left are dropped.
- **Limits.** The question has at most 32 000 characters (`MAX_TEXT_LENGTH`); a longer one gets 400.
  An earlier message over 32 000 characters is shortened, not refused: it keeps its first 2 000
  characters and its end, with a `[…]` line where the cut is. The question and the shortened earlier
  messages have at most 64 000 characters together (`MAX_TURN_CHARACTERS`, both in
  `src/chat/turnInput.ts`). Above that the start answers 413 with `reason` `size`: the browser drops
  its oldest messages and says so. There is no fixed number of messages. An answer has five minutes
  and ten model turns; the last turn offers no tools, so the assistant answers in text there. A stop,
  the five minutes and a lost token abort a tool call in flight too. A stop, the five minutes and a lost token end an answer also while it still
  waits for herp to hand out the provider, the tools or the user's name; it always ends with `done`
  and frees its running place. A user has at most three running answers; one more gets 429 with `reason`
  `limit`. One answer is read by at most four requests at once; one more gets 429.
- **herp in the browser keeps an answer alive.** The app acts as the user with a token that lives
  120 seconds, and every request that reads the answer brings a fresh one. An answer ends as stopped
  about 100 seconds after nothing reads it any more. A restart of the app loses running answers.
- **Why an answer failed.** The `error` event says it, and the app's log has it too
  (`chat turn <id> failed: …`). Without an assistant provider the event also has `reason`
  `provider`, so the panel can say it in its own words.
- **Record links.** With tools, the instructions ask the model to write the `_hid` of every record it
  names in backticks after its name. The panel turns such a hid into a link.

Record text and tool results that reach the model can steer it (prompt injection). The assistant only
gets tasks that read, and the system prompt tells the model to treat tool results as data, but choose
the AI Tasks a role may read with that in mind.

### Turn API

The app's internal API for the palette panel. Reached through the core as
`/apps/ai-herp-app/api/...`. Every route needs the user token, so the app must be granted
`actAsUser`. The tenant comes from the `x-tenant` header.

| Route | Answer |
|---|---|
| `POST /turns` `{question, history?}` | 202 `{turnId}`; 400 for a body that is not as below or a question over 32 000 characters; 413 with `reason` `size` over 64 000 characters together; 429 with `reason` `limit` at three running answers |
| `GET /turns/:turnId?after=n&wait=20` | `{events, next, done}`; held up to `wait` seconds while nothing happens |
| `GET /turns/:turnId/stream?after=n` | the same events as server-sent events |
| `POST /turns/:turnId/stop` | stops the answer |

`history` is a list of `{role, text}`, oldest first, with `role` `user` or `assistant` and `text` a
string; other keys of a message are ignored. An earlier message over 32 000 characters is shortened
to its start and its end. The question is a string with text. A refused body takes no running place.

An event is `{seq, type}` with type `text`, `reasoning`, `tool` (`callId`, `title`, `state`), `error`
(`message`, and `reason` `provider` when no assistant provider is set up) or `done` (`state`: done,
stopped, error). `done` is the last event. A turn can be read
for 60 seconds after its end; after that, and after a restart of the app, it answers 404. For an hour
after its end that 404 says how it ended: `{reason: "ended", state}`.

**Stream.** The first frame is the comment `: open` and goes out at once. Each event is one frame with
its `seq` as `id` and the event as JSON in `data`. After 15 seconds of silence a `: keepalive` comment
goes out. The last frame is `event: end` when the turn is over, or `event: reconnect` after 45 seconds;
both carry `{next}`, the offset to go on from. The client then opens a new stream, which also brings
the turn a fresh token.

### The palette panel

The app registers the palette entry `ask` ("Ask the assistant", `src/palette/assistantPalette.ts`)
with the registration and serves `build/ui/widgets`, where the widget build (`vite.widgets.config.ts`,
part of `build`) writes the panel bundle `palette.js`. The core reaches it as
`/apps/ai-herp-app/ui/widgets/palette.js`. The panel (`src/widgets/chat/AssistantPanel.tsx`) talks to
the app only through the host's `appFetch`. Its parts in `src/widgets/chat/`: the session that starts,
reads and hands over turns (`panelSession.ts`), the tab's conversation (`conversationStorage.ts`), the
history of a follow-up (`history.ts`), the record links (`recordLinks.ts`), the turn client with
stream and poll transport (`turnClient.ts`, `sseParser.ts`, `fetchApi.ts`), the reducer of a turn's
events (`chatState.ts`, `chatContext.ts`), the keeper that reads a running turn while no panel shows
it (`turnKeeper.ts`), and the rendering (`MessageList.tsx`, `Composer.tsx`, `ui.tsx`,
`ui.module.css`).

**Which transport the client uses.** It streams with `appFetch` of the host (widget API 1.6.0) and
polls on a host without it. When no first byte comes within 4 seconds, something on the way holds the
stream back: the client then polls and remembers that for the browser session (`sessionStorage`,
`herp.ai.chat.transport`). When a stream breaks later, the client goes on by polling at the offset it
reached, for that answer only.

The parts are built on herp-ui, the host's component kit, with a CSS Module for their own layout; a
spec keeps MUI and Emotion out.

## Texts

`config/translation.ai.de.yml` holds the German texts of the config, of the palette entry and of the
panel. A spec
(`src/config/assistantConfig.spec.ts`) fails when one is missing or when one is no longer used. The
texts of the node AI Prompt and the messages of the turn routes are English only.

## Develop

```
pnpm --filter herp-app-ai dev     # tsx watch, port from configuration/config.json
pnpm --filter herp-app-ai dev:widgets   # rebuilds the panel bundle on change
pnpm --filter herp-app-ai build   # server and panel bundle
pnpm --filter herp-app-ai test
pnpm --filter herp-app-ai type-check
```

`configuration/config.json` (gitignored) holds the connection to herp and the app's port; the core
writes the api key into it on install.
