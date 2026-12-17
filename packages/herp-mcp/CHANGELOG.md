# herp-mcp

## 1.0.3

### Patch Changes

- Updated dependencies [50ed67b]
  - herp-connect@1.3.2

## 1.0.2

### Patch Changes

- Updated dependencies [ebe0118]
  - herp-connect@1.3.1

## 1.0.1

### Patch Changes

- 1ffa0b5: ✨ New package `packages/herp-mcp` holds what herp apps that serve MCP share: `handleMcpRequest`, `jsonRpcError` and `rejectStatefulMethods` for stateless Streamable HTTP, `callerConnector` and `registerKeyHeaderRoute` for callers with api key headers, and `textResult` and `errorResult` for tool answers.
  `handleMcpRequest` runs no exchange for a caller that went away while the route was still busy before it: the server closes at once. `isCallerGone(raw)` tells such a response (closed, not ended) for other MCP routes.
  `registerKeyHeaderRoute(instance, path, connection, buildServer)` puts POST, GET and DELETE on the path. It answers 401 without the key headers and when `buildServer` throws `CallerRefused`. `buildServer` gets the caller's connector and the request and may be async.
  `@modelcontextprotocol/sdk` and `fastify` are peer dependencies of the package, so an app and the package share one `McpServer` and one `FastifyInstance` type. The SDK is a dependency too: the built code imports it at runtime, and the production install of an app image links no dev or peer dependency of a workspace package. fastify is imported for its types only. Build the package before the app, apps read `lib/`.
  The MCP Server app now takes this code from `herp-mcp`. Its endpoints answer as before. `CallerRefused` is the class of `herp-mcp`, `taskVisibility.ts` still exports it.
- 1ffa0b5: 🩹 A tool call that the caller cancels, or whose caller goes away, now aborts its requests to herp. Before, the tool ran to its end. A create or workflow start that herp already received still happens: the abort cannot undo it.
  The abort also arrives through the core's app proxy (`POST /api/mcp`, used by the AI app), with a core of this release.
  🩹 `handleMcpRequest` closes the server when the response closes, not the request. Node closes the request as soon as its body is read, so a fast server build could end the exchange before it ran ("Session not found"), and a caller that went away later was never noticed.
  🩹 A caller that goes away before the tool starts (while the app still loads and checks its tasks) gets no tool run at all, on `/mcp` and on `/api/mcp`.
  `POST /api/mcp` aborts the exchange when its caller goes away: the server closes, which aborts the signal of a running tool, and the route answers 499 to nobody. Every tool passes the signal of its call to its core calls (`runSearchTask`, `runListTask`, `runGetTask`, `runCreateTask` and `runWorkflowTask` take an optional `signal`).
- Updated dependencies [f57bceb]
- Updated dependencies [b9940c2]
  - herp-connect@1.3.0
