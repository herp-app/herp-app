# herp-app-webdav

## 1.2.1

### Patch Changes

- Updated dependencies [50ed67b]
  - herp-app@1.4.2
  - herp-expressions@0.2.1

## 1.2.0

### Minor Changes

- 0253597: 🔃 A folder of records can be sorted. Its sort decides which records it lists when there are more than its limit, for example the 200 newest orders. The folder editor sorts by one field of the entity or by when a record changed, a sort by several fields is written as JSON. Without a sort the records changed last come first, as before.

## 1.1.1

### Patch Changes

- herp-app@1.4.1

## 1.1.0

### Minor Changes

- 09b5f8a: 📁 The folder tree of WebDAV Access is now an app setting with its own editor: on the app's page under Settings → Folders you build it as a tree, with pickers for entities, the fields of the record above, and asset types. Folders fold, and a folder can be copied with everything below it and pasted elsewhere. A JSON view shows the whole tree to copy or paste. Saved settings take effect without a restart.
  ⚠️ After the update the app serves no folders until you paste them: copy the `mounts` of the app's `configuration/config.json` into the JSON view (the whole old `app` block works too). The other options of that block are settings as well: records per folder, listing cache, request log and failure messages.
  🧩 The mount list is read from `app.settings()` (setting `mounts`, the JSON text of the list) on ready and on `onSettingsChanged`; the resolver and the notifier take new settings through `configure()`, the request trace reads its switch per request. `src/mounts/mountTree.ts` parses and checks the tree for the app and the widget alike. The app ships its own bundle `webdav` with the widget type, the widget instance and the German texts.
  🐛 A folder with a records limit above 500 now lists all its records. herp hands out at most 500 per request, so the app loads larger lists in pages. A listing that takes long is loaded once, even when the file manager asks for it many times meanwhile.
  📖 The app now has its documentation on its page in herp, tab Documentation: connecting a drive, the folder tree, the settings and working with files.

### Patch Changes

- Updated dependencies [3a647fd]
- Updated dependencies [13489d2]
- Updated dependencies [1a6e4a2]
- Updated dependencies [96e148c]
- Updated dependencies [a681616]
- Updated dependencies [13489d2]
  - herp-app@1.4.0
  - herp-expressions@0.2.0

## 1.0.8

### Patch Changes

- herp-app@1.3.3

## 1.0.7

### Patch Changes

- herp-app@1.3.2

## 1.0.6

### Patch Changes

- herp-app@1.3.1

## 1.0.5

### Patch Changes

- Updated dependencies [a5885f0]
- Updated dependencies [3cbb3ea]
- Updated dependencies [3cbb3ea]
  - herp-app@1.3.0

## 1.0.4

### Patch Changes

- Updated dependencies
  - herp-app@1.2.0

## 1.0.3

### Patch Changes

- Updated dependencies [58b3e4b]
- Updated dependencies [3932320]
- Updated dependencies [1eb8903]
- Updated dependencies [eebd112]
  - herp-expressions@0.1.0
  - herp-app@1.1.0

## 1.0.2

### Patch Changes

- herp-app@1.0.3

## 1.0.1

### Patch Changes

- Updated dependencies [739b579]
  - herp-app@1.0.2
