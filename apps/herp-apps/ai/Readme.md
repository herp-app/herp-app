# AI app

Connects LLM providers to herp. Workflows ask a model through the node **AI Prompt** and get its answer
back as a **validated object** that downstream nodes read like any other node output. Concept and
plan: `notes/AI_APPS_PLAN.md`, `notes/HERP_AI_IMPLEMENTATION_PLAN.md`.

> **Local tests only.** A provider's API key is a plain text field that **every user can read**, until
> herp has a secret field. The app is not released before that. No workflow may trigger on or fetch
> `aiProvider` records — the key would land in a job's context.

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
names. A model still calling tools at **Max. steps** fails the node too, naming how often it called
each tool, and so does a text answer the provider cut off after the tools (finish reason length, content filter or error) when there is no
output schema; with one, the check against the schema catches it. While tools run the provider does
not enforce the format, because that would leave no room for a tool call: with Thinking Off, only the
repair round is enforced. Without selected tools the node makes no MCP call and needs neither a token
nor the MCP Server app.

Whoever may write AI Tasks or AI Providers decides what jobs read as their user, so a person with fewer rights can reach the data of a person with more: restrict writing these records if your roles differ.

Record text in the prompt or its data can steer the selected tools (prompt injection), so choose tasks
as narrow as the least trusted author of that text. Tool data in `text` and `result` is stored with the
job, so anyone who can see the Runs tab can read it.

**Tenant.** The provider is read in the job's tenant, else in the default tenant: providers are
infrastructure that a workflow of any tenant may use. **Nothing is kept between runs** — every run
reads its provider and builds its model afresh, so no run sees another one's state.

The node runs synchronously with a five-minute budget: a failed answer must fail the node with its
reason, which the engine's async channel cannot report.

## Develop

```
pnpm --filter herp-app-ai dev     # tsx watch, port from configuration/config.json
pnpm --filter herp-app-ai test
pnpm --filter herp-app-ai type-check
```

`configuration/config.json` (gitignored) holds the connection to herp and the app's port; the core
writes the api key into it on install.
