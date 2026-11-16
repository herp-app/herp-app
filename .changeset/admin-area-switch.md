---
"api": minor
"herp-types": minor
---

admin: 🔑 New right "Open the admin area" (`Special` with the fields `ui, adminArea`, action read). A user who holds it sees the Administration and Setup personas and the Admin menu, without being an administrator. Administrators see them as before. The right is given to no role on installation, an administrator sets it by hand.
admin: 🛡️ The Admin menu no longer follows the right "System: read", it follows the new right. The System menu still needs "System: read". The new right only opens the area. The tiles on the Admin Overview still need their own rights (for example "System: read" for the core card and the latest logs, "App: read" for the services and app updates), so without them these tiles fail.
admin: 🔑 The app settings are now a right you can give to a role ("App: settings"). Before, only administrators could read and save them. Note that a role with "App: all" now also gets the settings. New right "App: logs" to read the container log of an app, the log itself comes later. Both rights are given to no role on installation.
dev: 🔑 `GET /api/personas/:id` returns nothing for the Administration and Setup personas when the user may not open the admin area, the same as the persona list. The admin area right is registered in both shapes, `Special` with fields and the flat `Special__ui__adminArea` that app manifests declare, like `content.createdFields`.
dev: 🧭 `GET /api/apps/:id` now carries `_can: { settings, logs }` (type `IAppCapabilities` in herp-types), so a page can show only the tabs the viewer can use.
