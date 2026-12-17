# herp-app-mcp

## 1.3.2

### Patch Changes

- Updated dependencies [41f6d5f]
- Updated dependencies [50ed67b]
- Updated dependencies [8fe57e2]
- Updated dependencies [49de800]
  - herp-types@0.5.0
  - herp-app@1.4.2
  - herp-connect@1.3.2
  - herp-mcp@1.0.3

## 1.3.1

### Patch Changes

- Updated dependencies [ebe0118]
  - herp-connect@1.3.1
  - herp-app@1.4.1
  - herp-mcp@1.0.2

## 1.3.0

### Minor Changes

- 1ffa0b5: ✨ AI Tasks have a new kind "Create". Its tool creates one record of the target entity with the rights of the caller. Pick the Input Fields the model may set. Text, number, yes/no, date, day (dateOnly), single reference and enumeration fields can be set, and the list offers only fields of these types. A stored field of another type is left out. The system fields (created by, created at, updated by, updated at, deleted) are still in the list but never become a parameter, herp sets them itself. A call that names another field is refused and creates nothing.
  ⚠️ Create tasks are offered to outside MCP clients on the MCP endpoint (POST /mcp) only. The AI chat inside herp does not get them yet, also when the task is selected there.
  🩹 When herp refuses a tool call, the tool error now holds the reason of herp, for example a missing required field. Before it said only "Request failed with status code 400".
  ⚠️ Every refused create call writes an error to the system log of herp.
  Tools carry MCP annotations. Search, list and get have `readOnlyHint: true`, create has `readOnlyHint: false` and `destructiveHint: false`.
  A tool error for a failed herp call starts with `Error: herp answered HTTP <status>` and adds `message`, `errorText`, `path` and `reason` of the response body. The failed call itself is never passed on.
  The stored block of a create task is `kind: { create: { inputFields: [...] } }`.
- 1ffa0b5: ⚠️ The endpoint POST /mcp/admin is removed and now answers 404. It had no tools. The tools for administrators are in the new app mcp-admin on its own port.
  The setting `app.adminTools` in the app configuration is no longer read. An operator who set it can remove it; leaving it does no harm.
  `buildAdminServer` and the type `IMcpAppConfiguration` are removed. The app is a plain `HerpApp` without settings of its own.
- 1ffa0b5: ✨ A search or list tool now tells the model when it shows fewer records than it found, for example "Showing the 3 best of 16 matches. Do not load the rest. Use a more specific search term if you need another record." Before, many models searched again with other terms to get the rest, which took long and could end in a loop.
  ✨ AI Tasks of the kinds Search and List have a new field "Result Note" to write this text yourself. `{{shown}}`, `{{total}}` and `{{limit}}` are filled in, other placeholders stay as they are. An empty field uses the default text. The note is not sent when every match is shown.
  The answer of a search is `{ total, results, note? }`, the answer of a list `{ count, total, results, note? }`. The defaults are `DEFAULT_RESULT_NOTES` in `taskRunner.ts`.
- 1ffa0b5: 🧭 The AI Task form now offers the fields of the target entity for Output Fields, Filter Fields, Populate and Sort By. Before, every field name had to be typed. Choose the target entity first, the lists are locked until then.
  ✍️ Output Fields, Filter Fields and Populate still take a path into a field, for example `customer._label`. Type it and press Enter. The path must start with a field of the target entity. The record's own `_label` and `_hid` can be typed too. Paths that are already stored stay as they are.
  ⚠️ Sort By offers top-level fields only. A stored sort path with a dot shows as empty in the form. It is kept until another field is picked.
  ⚠️ This version needs a herp core that knows the option "Allow typed paths" of the multiple field selector.
- 1ffa0b5: ✨ The tool list on the MCP endpoint (POST /mcp) now shows only the tasks the user of the api key may use. A task is hidden when the user may not read its target entity, or may not start its workflow.
  ⚠️ A tool list with a wrong api key or secret now answers 401 as soon as one AI Task is enabled. Before it answered the full list and only the tool call failed.
  ⚠️ Each tool list sends one read request per target entity and one per workflow to herp. A hidden task writes a 403 entry in the system log.
  `visibleTaskHids(tasks, connector, caller)` takes `"user"` or `"key"` as third argument. It only chooses the text of a refusal. `UserTokenRefused` is now `CallerRefused`.
  `isToolsList` is exported from `mcpRoutes.ts` and also finds a `tools/list` inside a batch.
  Tool calls on POST /mcp are not probed. The rights of the caller in herp decide every run.
- 1ffa0b5: ✨ AI Tasks have a new kind "Workflow". Its tool starts a workflow through its manual trigger with the execute right of the caller. Pick the workflow, the Trigger when the workflow has more than one manual trigger, and the Input Keys the model may set as trigger data.
  ⚠️ A workflow tool answers the job id only. It does not wait for the job and does not return its result.
  ⚠️ Workflow tasks are offered to outside MCP clients on the MCP endpoint (POST /mcp) only. The AI chat inside herp does not get them yet, also when the task is selected there.
  ⚠️ Target Bundle and Target Entity are no longer required in the AI Task form, because a workflow task has none. A search, list, get or create task without them is still left out, with a warning in the log of the app.
  ⚠️ An Input Key must be letters, digits, "_" and "-" and start with a letter or "_". A task with another key or a reserved name like "constructor" is left out, with a warning in the log of the app.
  The stored block of a workflow task is `kind: { workflow: { workflow: "Workflow.<hex>", trigger?: "...", inputFields?: [...] } }`.
  A workflow tool posts `/workflows/<hid>/trigger` with `{ source: "manual", trigger?, data }` and answers `{ jobId }`. A dropped start is a tool error. The tool has `readOnlyHint: false`. Its input schema is strict, so a call with a key that is no Input Key is refused and starts nothing. A tool without Input Keys also runs when the call has no `arguments`.
  A tool list that hides tasks probes a workflow task with `GET /workflows/<hid>/trigger-info?source=manual`. A Trigger Key is encoded as the URL of the call encodes it (an apostrophe as `%27`), so the signed path is the sent one. The task is hidden on a refusal, a missing trigger or a disabled workflow.

### Patch Changes

- 1ffa0b5: ✨ New package `packages/herp-mcp` holds what herp apps that serve MCP share: `handleMcpRequest`, `jsonRpcError` and `rejectStatefulMethods` for stateless Streamable HTTP, `callerConnector` and `registerKeyHeaderRoute` for callers with api key headers, and `textResult` and `errorResult` for tool answers.
  `handleMcpRequest` runs no exchange for a caller that went away while the route was still busy before it: the server closes at once. `isCallerGone(raw)` tells such a response (closed, not ended) for other MCP routes.
  `registerKeyHeaderRoute(instance, path, connection, buildServer)` puts POST, GET and DELETE on the path. It answers 401 without the key headers and when `buildServer` throws `CallerRefused`. `buildServer` gets the caller's connector and the request and may be async.
  `@modelcontextprotocol/sdk` and `fastify` are peer dependencies of the package, so an app and the package share one `McpServer` and one `FastifyInstance` type. The SDK is a dependency too: the built code imports it at runtime, and the production install of an app image links no dev or peer dependency of a workspace package. fastify is imported for its types only. Build the package before the app, apps read `lib/`.
  The MCP Server app now takes this code from `herp-mcp`. Its endpoints answer as before. `CallerRefused` is the class of `herp-mcp`, `taskVisibility.ts` still exports it.
- 1ffa0b5: 🧭 The AI Task form asks for the Label first. The Tool Name below it is still made from the label.
  ✍️ The Description is now a text area that grows with the text.
  🧹 For the kind "Workflow" the form hides Target Bundle, Target Entity, Output Fields and Populate. A workflow task uses none of them. Values stored before stay in the record and are ignored.
  🧭 Input Fields of a create task lists only the fields a tool can set: text, number, yes/no, date, day, single reference and enumeration. A field of another type that is already stored stays as a chip and can be removed.
  🧭 The Trigger of a workflow task is picked from the manual triggers of the chosen workflow that have a key. Before, the key had to be typed. The field is not shown when the workflow has no manual trigger with a key.
  ⚠️ This version needs a herp core that knows the option "Field types" of the field selectors and the widget "Workflow trigger selector".
  The stored record of a task is unchanged. `CREATE_PARAMETER_TYPES` in `mcpServers.ts` names the field types a create tool takes, and a spec keeps the list of the form widget the same.
- 1ffa0b5: 🩹 A tool call that the caller cancels, or whose caller goes away, now aborts its requests to herp. Before, the tool ran to its end. A create or workflow start that herp already received still happens: the abort cannot undo it.
  The abort also arrives through the core's app proxy (`POST /api/mcp`, used by the AI app), with a core of this release.
  🩹 `handleMcpRequest` closes the server when the response closes, not the request. Node closes the request as soon as its body is read, so a fast server build could end the exchange before it ran ("Session not found"), and a caller that went away later was never noticed.
  🩹 A caller that goes away before the tool starts (while the app still loads and checks its tasks) gets no tool run at all, on `/mcp` and on `/api/mcp`.
  `POST /api/mcp` aborts the exchange when its caller goes away: the server closes, which aborts the signal of a running tool, and the route answers 499 to nobody. Every tool passes the signal of its call to its core calls (`runSearchTask`, `runListTask`, `runGetTask`, `runCreateTask` and `runWorkflowTask` take an optional `signal`).
- Updated dependencies [3a647fd]
- Updated dependencies [a0aa87c]
- Updated dependencies [13489d2]
- Updated dependencies [21a928d]
- Updated dependencies [1a6e4a2]
- Updated dependencies [f57bceb]
- Updated dependencies [1ffa0b5]
- Updated dependencies [716faa0]
- Updated dependencies [b9940c2]
- Updated dependencies [1ffa0b5]
- Updated dependencies [96e148c]
- Updated dependencies [a681616]
- Updated dependencies [36fde33]
- Updated dependencies [1c7de18]
- Updated dependencies [89c0f20]
  - herp-types@0.4.0
  - herp-app@1.4.0
  - herp-connect@1.3.0
  - herp-mcp@1.0.1

## 1.2.6

### Patch Changes

- Updated dependencies [9c4d422]
- Updated dependencies [e1e7186]
- Updated dependencies [f38cdaf]
- Updated dependencies [ced843b]
- Updated dependencies [203d5b2]
  - herp-types@0.3.0
  - herp-connect@1.2.3
  - herp-app@1.3.3

## 1.2.5

### Patch Changes

- Updated dependencies [8c139d1]
- Updated dependencies [1933813]
- Updated dependencies [75a2814]
- Updated dependencies [92f9773]
- Updated dependencies [75a2814]
- Updated dependencies [6759d10]
  - herp-types@0.2.0
  - herp-app@1.3.2
  - herp-connect@1.2.2

## 1.2.4

### Patch Changes

- Updated dependencies [9395f38]
  - herp-types@0.1.1
  - herp-app@1.3.1
  - herp-connect@1.2.1

## 1.2.3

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

## 1.2.2

### Patch Changes

- Updated dependencies
  - herp-app@1.2.0

## 1.2.1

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

## 1.1.4

### Patch Changes

- Updated dependencies [ab5e080]
  - herp-connect@1.0.1
  - herp-app@1.0.3

## 1.1.2

### Patch Changes

- Updated dependencies [739b579]
  - herp-app@1.0.2
