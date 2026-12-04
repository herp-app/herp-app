---
"herp-widget": minor
"web": patch
---

dev: ✨ Widget API 1.6.0: `appFetch(appName, path, init?)` is a `fetch` against an app's own API (`/apps/<app>/api`). It sends the user's token, asks for a new one once on a 401 and returns the `Response` untouched. Use it for answers that arrive in pieces, like a server-sent event stream; `createAppApi` (axios) only hands out a complete answer.
dev: A widget that must also run on an older host (widget API before 1.6.0) imports the namespace (`import * as herpWidget from "herp-widget"`) and checks `typeof herpWidget.appFetch === "function"` before it streams. A named import of `appFetch` keeps the bundle from loading on an older host.
dev: A new spec pins that the core's app proxy passes an answer on piece by piece and keeps the stream headers.
