# MCP Server

Exposes admin-defined **AI tasks** as [MCP](https://modelcontextprotocol.io) tools, so LLM
clients (LM Studio, Claude, …) can search and read herp content — always with the calling
user's own permissions.

This is the LLM → herp direction. The planned AI service (workflow nodes calling LLM
providers) is the opposite one; the two meet in `kind: workflow` tasks.

## How it works

- Admins define tasks as `aiTask` documents (menu **AI Tasks**, shipped with this app):
  tool name, LLM-facing description, kind (`search` / `get`), target bundle/entity, the
  output fields returned to the model, references to populate, and a result limit.
- The app serves a **stateless Streamable-HTTP MCP endpoint** on the ingress port:
  `POST /mcp`. Every enabled task appears there as one MCP tool.
- Callers authenticate with their herp api key pair via headers; the app signs the herp
  api requests on their behalf, so the Provider layer enforces the **caller's**
  permissions. The app's own key only reads the task definitions.

## Client configuration (LM Studio example)

```json
{
  "mcpServers": {
    "herp": {
      "url": "http://<host>:<mapped-port>/mcp",
      "headers": {
        "X-Herp-Api-Key": "<api key>",
        "X-Herp-Api-Secret": "<api secret>"
      }
    }
  }
}
```

## Admin toolset

`POST /mcp/admin` exists behind a deliberate gate: it only answers when the operator
enables it in `configuration/config.json` — the custom app section lives under the file's
`app` wrapper:

```json
{
  "app": {
    "connection": { "…": "…" },
    "server": { "…": "…" },
    "app": { "adminTools": true }
  }
}
```

The toolset itself (schema introspection, config writes via migrations) is not built yet.

## Task kinds

| Kind | Status | Input |
|---|---|---|
| `search` | ✅ full-text search, hydrates the top hits | `query` |
| `list` | ✅ exact filters via the content api (Mongo-style, any field) — one optional named parameter per configured filter field, values combined with AND | the task's filter fields |
| `get` | ✅ fetch one document by hid (scoped to the task's entity) | `hid` |
| `create` | planned | — |
| `workflow` | planned (trigger a workflow, domain logic stays there) | — |

Example task (create it as an AI Task document on your instance — tasks are instance
content, this generic app ships none; the examples below use the shipping app's
entities):

```
name:          searchParcels
description:   Search parcels by free text, e.g. a receiver name or city. Returns
               the receiver, the costs and the carrier.
kind:          search
targetBundle:  shipping
targetEntity:  parcel
outputFields:  receiver, parcelCosts, carrier
populate:      carrier
resultLimit:   3
```

A `list` example — exact instead of fuzzy:

```
name:          listCarriers
description:   List shipping carriers filtered exactly. Use this instead of the
               search when the user names a carrier or asks for active ones.
kind:          list
targetBundle:  shipping
targetEntity:  shippingCarrier
filterFields:  machineName, inUse
outputFields:  label, machineName, inUse
resultLimit:   10
```

Numeric strings match both their string and number form, so a model passing `"4711"`
still finds the number `4711`.

## Local development

```bash
pnpm --filter herp-app-mcp dev
```

The dev app registers against the api from its `configuration/config.json` (created on
first run) and receives its key pair with the install callback.
