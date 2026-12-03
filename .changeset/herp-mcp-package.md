---
"herp-mcp": patch
"herp-app-mcp": patch
---

dev: ✨ New package `packages/herp-mcp` holds what herp apps that serve MCP share: `handleMcpRequest`, `jsonRpcError` and `rejectStatefulMethods` for stateless Streamable HTTP, `callerConnector` and `registerKeyHeaderRoute` for callers with api key headers, and `textResult` and `errorResult` for tool answers.
dev: `handleMcpRequest` runs no exchange for a caller that went away while the route was still busy before it: the server closes at once. `isCallerGone(raw)` tells such a response (closed, not ended) for other MCP routes.
dev: `registerKeyHeaderRoute(instance, path, connection, buildServer)` puts POST, GET and DELETE on the path. It answers 401 without the key headers and when `buildServer` throws `CallerRefused`. `buildServer` gets the caller's connector and the request and may be async.
dev: `@modelcontextprotocol/sdk` and `fastify` are peer dependencies of the package, so an app and the package share one `McpServer` and one `FastifyInstance` type. The SDK is a dependency too: the built code imports it at runtime, and the production install of an app image links no dev or peer dependency of a workspace package. fastify is imported for its types only. Build the package before the app, apps read `lib/`.
dev: The MCP Server app now takes this code from `herp-mcp`. Its endpoints answer as before. `CallerRefused` is the class of `herp-mcp`, `taskVisibility.ts` still exports it.
