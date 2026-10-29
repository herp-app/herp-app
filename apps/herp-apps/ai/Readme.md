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
  field designer; field descriptions tell the model what to put in), temperature, max. answer tokens.
- **Inputs:** the prompt and the instructions (multi-line, with pills), the data the prompt is about
  (appended to the prompt as JSON).
- **Outputs:** `result` (the validated object, or the text without an output schema), `text` (the raw
  answer), `model`, `usage` (tokens). Downstream nodes read a field of the answer as
  `{{context(nodes:/<nodeId>/result/<field>;)}}`.

The provider gets the schema as structured-output format where it supports one, and in the
instructions in any case (small local models need it). Every answer is checked against the schema;
`null` in an optional field counts as left out. An answer that does not match gets one repair round
with the errors; a second miss fails the node with the reason.

**Tenant.** The provider is read in the job's tenant, else in the default tenant: providers are
infrastructure that a workflow of any tenant may use. **Nothing is kept between runs** — every run
reads its provider and builds its model afresh, so no run sees another one's state.

The node runs synchronously with a three-minute budget: a failed answer must fail the node with its
reason, which the engine's async channel cannot report.

## Develop

```
pnpm --filter herp-app-ai dev     # tsx watch, port from configuration/config.json
pnpm --filter herp-app-ai test
pnpm --filter herp-app-ai type-check
```

`configuration/config.json` (gitignored) holds the connection to herp and the app's port; the core
writes the api key into it on install.
