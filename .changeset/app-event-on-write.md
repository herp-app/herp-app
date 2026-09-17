---
"api": patch
---

dev: 📣 Every write of an app record (install, update, registration) is announced as `app:update` under the source `["app", <hid>]` on the event bus, so a browser can refresh what the app delivers.
