---
"herp-app-webdav": minor
---

admin: 📁 The folder tree of WebDAV Access is now an app setting with its own editor: on the app's page under Settings → Folders you build it as a tree, with pickers for entities, the fields of the record above, and asset types. Folders fold, and a folder can be copied with everything below it and pasted elsewhere. A JSON view shows the whole tree to copy or paste. Saved settings take effect without a restart.
admin: ⚠️ After the update the app serves no folders until you paste them: copy the `mounts` of the app's `configuration/config.json` into the JSON view (the whole old `app` block works too). The other options of that block are settings as well: records per folder, listing cache, request log and failure messages.
dev: 🧩 The mount list is read from `app.settings()` (setting `mounts`, the JSON text of the list) on ready and on `onSettingsChanged`; the resolver and the notifier take new settings through `configure()`, the request trace reads its switch per request. `src/mounts/mountTree.ts` parses and checks the tree for the app and the widget alike. The app ships its own bundle `webdav` with the widget type, the widget instance and the German texts.
admin: 🐛 A folder with a records limit above 500 now lists all its records. herp hands out at most 500 per request, so the app loads larger lists in pages. A listing that takes long is loaded once, even when the file manager asks for it many times meanwhile.
admin: 📖 The app now has its documentation on its page in herp, tab Documentation: connecting a drive, the folder tree, the settings and working with files.
