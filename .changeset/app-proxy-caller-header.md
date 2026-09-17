---
"api": patch
"herp-types": patch
---

dev: 👤 The app proxy forwards the authenticated user to the app under the `x-herp-caller` header (`APP_CALLER_HEADER` / `callerOf` in `herp-types/utils`), dropping whatever a client claimed under that name, so an app can act in the user's name — a calculation result names the user who asked for it as its author instead of the app.
