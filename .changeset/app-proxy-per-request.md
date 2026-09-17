---
"api": patch
---

admin: 🔌 An app installed, re-registered or moved after the api came up is reachable at once: the app proxy is one wildcard route per kind (`/apps/<app>/ui`, `/apps/<app>/api`) that looks the app's address up per request instead of registering a fixed upstream per app at boot. An unknown app answers 404, one without a running instance 503.
