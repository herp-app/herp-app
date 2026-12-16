# MCP Server

Exposes admin-defined **AI tasks** as [MCP](https://modelcontextprotocol.io) tools, so LLM
clients (LM Studio, Claude, …) can search, read and create herp content and start workflows —
always with the calling user's own permissions.

This is the LLM → herp direction. The AI app (workflow nodes calling LLM providers) is the
opposite one; it calls the read tasks as tools.

## How it works

- Admins define tasks as `aiTask` documents (menu **AI Tasks**, shipped with this app): a
  label, the tool name generated from it, an LLM-facing description (a textarea), the target bundle
  and entity (picked from lists, stored as references), the output fields returned to the
  model and the references to populate, and the **kind**: a choice that brings only its
  own settings — a search its result limit, a list its filter fields, result limit and
  sort order, a get nothing more, a create its input fields, a workflow the workflow to
  start with its trigger (picked from the keyed manual triggers of that workflow) and input
  keys. A workflow task has no target bundle and entity: the form hides both, and the output
  fields and populate with them, once the kind is Workflow. The input fields of a create
  offer only the fields a tool parameter can take (text, number, yes/no, date, day, single
  reference, enumeration).
- The app serves a **stateless Streamable-HTTP MCP endpoint** on the ingress port:
  `POST /mcp`. Every enabled task appears there as one MCP tool, except a task the app
  cannot make a tool of, for example one with no kind chosen, a list without filter fields
  or a target that is not a readable bundle and one of its entities: it leaves that task
  out, with a warning in its log.
- Callers authenticate with their herp api key pair via headers; the app signs the herp
  api requests on their behalf, so the Provider layer enforces the **caller's**
  permissions. `tools/list` hides the tasks the key's user may not read, or may not start for
  a workflow task: one probe per target entity and one per workflow and trigger key on each
  tool list, a refused one logs a 403 in the system log. A key pair herp refuses at such a
  probe answers 401 with `herp refused the api key: <reason>.`, so a tool list with invented
  keys fails once a task exists. This is tidiness, not a boundary: the caller's rights decide
  every tool run, and a tool call is not probed. The public port runs without a tenant, so
  tasks and probes use the default tenant. The app's own key only reads the task definitions and, to name their
  targets, the target bundle and entity records. The manifest asks for bundle and entity
  read for this (structure only, no content); without either the app can name no target and
  serves no tool.
- herp's own apps reach the tools through the core's app proxy: `POST /api/mcp` on the
  core-facing port, for an app `connector.asUser(token).appApi("mcp.herp.app").post("/mcp", message)`.
  It takes the user token the proxy forwards and no key headers, so the tool list and every
  tool run as the **calling user**. Each message names its tasks as hids in
  `params._meta["app.herp.mcp/tasks"]`: only those become tools, and `tools/list` hides the
  ones whose target entity the user may not read (one read probe per entity, a refused one
  logs a 403 in the system log). This is tidiness, not a boundary: the user's rights decide
  every tool run. Tasks come from the request's tenant, then the default tenant; of two
  selected tasks with one name, the first wins.
- The manifest asks for `actAsUser` for this route; the operator grants it in the install
  or update review. Without the grant the core forwards no token and `/api/mcp` answers 401.
- Whoever may write AI Tasks or AI Providers decides what jobs read as their user, so a person with fewer rights can reach the data of a person with more: restrict writing these records if your roles differ.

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

## Tools for administrators

This app serves AI tasks only. The tools that read and write the herp configuration are in
their own app, [mcp-admin](../mcp-admin/Readme.md), on its own port.

`POST /mcp/admin` and the setting `app.adminTools` are gone. The endpoint answers 404, and a
setting left in `configuration/config.json` is ignored and can be removed.

## Task kinds

| Kind | What the tool does | Input | Settings of the kind |
|---|---|---|---|
| `search` | full-text search, hydrates the top hits; answers `{ total, results, note? }` | `query` | result limit, result note |
| `list` | exact filters via the content api (Mongo-style, any field) — one optional named parameter per configured filter field, values combined with AND, rows in the task's sort order (without one, last changed first); answers `{ count, total, results, note? }`, `total` counting every match | the task's filter fields, at least one | filter fields, result limit, result note, sort (field and direction) |
| `get` | fetch one document by hid (scoped to the task's entity) | `hid` | none — its one lookup is "By hid" |
| `create` | creates one record of the task's entity with the caller's rights; answers the `_hid` and the output fields of the new record | the task's input fields, at least one | input fields |
| `workflow` | starts a workflow through its manual trigger with the caller's execute right; answers `{ jobId }` and does not wait for the job | the task's input keys, all optional | workflow, trigger key, input keys |

When a search or list shows fewer records than it matched, the answer carries a `note` for the model: the task's Result Note with `{{shown}}`, `{{total}}` and `{{limit}}` filled in, or a default text that says not to load the rest and to search more exactly. Without it many models search again with other terms and can end in a loop.

A `workflow` tool takes one optional parameter per input key, as text, a number or yes/no; a key
has no type the tool could read. The parameters go to the workflow as its trigger data. Any other
key is refused before the start (the tool's input schema is strict) and `null` counts as left
out. Without input keys the tool takes no parameters and starts the workflow with empty data,
also when the call leaves `arguments` out. The trigger is only needed when the workflow has more
than one manual trigger; the form offers the manual triggers that have a key and stores the key,
and it shows no trigger field for a workflow without a keyed one. The start is asynchronous: the answer is the job id, and the caller
cannot read the job with the execute right alone. A start the workflow's concurrency policy drops
comes back as a tool error. The app skips, with a warning, a workflow task whose workflow is no
Workflow hid or that has an input key that cannot be a parameter name (letters, digits, `_` and
`-`, starting with a letter or `_`, and no reserved name such as `constructor`). The target bundle
and entity are optional and hidden in the form for this kind; a task of another kind without them is skipped.
In a tool list that hides what the caller may not use, a workflow task is asked for with
`GET /workflows/<hid>/trigger-info?source=manual` (with `&trigger=<key>` for a trigger key,
encoded as the URL of the call encodes it, so the signed path is the sent one): it is hidden when the caller lacks the execute
right, the workflow or its manual trigger is missing, or the workflow is disabled.

A `create` tool takes one optional parameter per input field, typed from the field of the target
entity: text, number, yes/no, a date as ISO text, a day (`dateOnly`) as `YYYY-MM-DD`, a single
reference as the `_hid` of the record, an enumeration as its key. An input field of another type (a list, a document, an asset, ...) or
one the entity does not have is left out with a warning, and a task with no usable input field
makes no tool. The system fields `createdBy`, `createdAt`, `updatedBy`, `updatedAt` and `deleted`
are left out the same way: the Input Fields list still shows them (it filters by field type only),
but herp sets them itself. Any other field is refused before the create (the tool's input schema is strict),
and `null` counts as left out. The tool does not know
which fields are required: herp checks the record, and its reason comes back as the tool error.
The answer is what the create call returned. It is not read again, so an output path across a
reference stays empty. The tool list still probes the read right on the target, so a caller who
may create but not read does not see the tool.

Write kinds (create and workflow) are offered on the public `POST /mcp` only. `POST /api/mcp`
leaves a selected create or workflow task out, until the AI chat asks the user before a write.

A caller that cancels a tool call or goes away (its connection closes before the answer) aborts the
call's requests to herp on both routes, but a create or workflow start that herp already received
still happens: the abort cannot undo it. On `POST /api/mcp` the core's app proxy closes its call
when the AI app gives up, so the tool stops there too.

Every tool carries MCP annotations: `readOnlyHint: true` on search, list and get,
`readOnlyHint: false` and `destructiveHint: false` on create, `readOnlyHint: false` alone on
workflow (what a workflow changes is its own matter). When herp refuses a call, the tool
error holds the status and herp's own reason, for example
`Error: herp answered HTTP 400: Value is required for field [title] in schema invoices`.

The kind is a block field, so a task stores only its choice:
`kind: { search: { resultLimit: 3 } }`,
`kind: { list: { filterFields: [...], resultLimit: 10, sort: { field: "createdAt", direction: "desc" } } }`,
`kind: { get: "hid" }`, `kind: { create: { inputFields: [...] } }` or
`kind: { workflow: { workflow: "Workflow.<24 hex>", trigger: "...", inputFields: [...] } }`. The targets are stored as hids:
`targetBundle: "Bundle.<24 hex>"`, `targetEntity: "Entity.<24 hex>"`. Tasks from before
1.2.0 stored the kind as text and the target as names; such a record breaks every list read
that includes it, the app's own too while the task is enabled. Delete them, then create
them anew.

Output fields are paths: a dot walks into a document, a block, a list or a reference, and
`_label` is a record's display label. A reference on the way is populated by the app itself:
`customer._label` gives "01234 - Acme" and `customer._hid` the customer's hid for a
follow-up call. A list is read item by item, one entry per item (`null` where an item has
none), so `positions.qty` and `positions.product._label` stay aligned. `populate` is for
outputting a reference as a whole. A populated reference shows as the first of its
`realName`, `name`, `label`, `title` and `email` it has, instead of its hid; that includes
a reference another output path crosses, so next to `customer._label` output
`customer._hid` rather than `customer` for the hid. One read populates at most 32 paths: each
prefix of an output path that can end at a reference counts as one (a list field or a document
inside a referenced record counts too; the app skips the fields of the target entity that are no
reference, and leaves a keyValue's key out), and so does each `populate` path. A task that needs
more is refused when it runs.

Example task (create it as an AI Task document on your instance — tasks are instance
content, this generic app ships none; the examples below use the order of the
ordermanagement app):

```
label:         Search Orders           (tool name: searchOrders)
description:   Search orders by free text, e.g. a customer name or a note. Returns
               the order number, the status, the delivery date and the customer.
targetBundle:  Ordermanagement
targetEntity:  Order
outputFields:  orderNumber, status, deliveryDate, customer
populate:      customer
kind:          Search — result limit 3
```

A `list` example — exact instead of fuzzy:

```
label:         List Orders             (tool name: listOrders)
description:   List orders filtered exactly. Use this instead of the search when
               the user names an order number or asks for the orders of a status.
targetBundle:  Ordermanagement
targetEntity:  Order
outputFields:  orderNumber, status, deliveryDate, customer._label
kind:          List — filter fields orderNumber, status; result limit 10;
               sort by deliveryDate, ascending
```

Filter values go to herp as text, and herp converts them to the field's type, so a model
passing `"4711"` or `4711` finds the number `4711` as well as the text `"4711"`.

## Local development

```bash
pnpm --filter herp-app-mcp dev
```

The dev app registers against the api from its `configuration/config.json` (created on
first run) and receives its key pair with the install callback.
