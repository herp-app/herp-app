---
"api": patch
---

admin: 🩹 The app proxy (`/apps/<app>/ui/*` and `/apps/<app>/api/*`) ends its request to an app as soon as the caller goes away, for example when the AI app stops a chat turn while an MCP tool still runs. Before, the proxy kept that request open, so the app worked to the end for nobody. A caller that leaves before the proxy starts never reaches the app.
dev: 🩹 The proxy reaches the apps through its own undici agent, which gives each request the signal of its caller. A request ended this way is not logged as an app failure. Real failures are logged and answered as before.
dev: The signal fires only for an answer that was not ended. A request herp Cloud tunnels (through `fastify.inject`) that ended normally does not fire it, while an answer the tunnel gives up still ends the request to the app.
