# herp-app

## 1.4.2

### Patch Changes

- 50ed67b: 📖 Every package has a README on npm, with what it is for and an example.
- Updated dependencies [41f6d5f]
- Updated dependencies [50ed67b]
- Updated dependencies [8fe57e2]
- Updated dependencies [49de800]
  - herp-types@0.5.0
  - herp-blocks@0.2.1
  - herp-connect@1.3.2
  - herp-times@0.1.1
  - herp-widget@2.0.1

## 1.4.1

### Patch Changes

- Updated dependencies [ebe0118]
  - herp-connect@1.3.1

## 1.4.0

### Minor Changes

- 3a647fd: 🧹 A card in a form or a record page is left out when none of its places holds anything, for example the card of a feature that is switched off. A card whose fields are only hidden by a condition stays, and so does a card that shows "+N empty".
  🧹 A group in the left menu without an entry to show is left out.
  🔌 herp-app checks the key `feature` of an app migration when the app starts: a Feature hid that names a feature yml of the package, in the bundle of the migration. An operation that carries `feature` or writes a feature stops the start too. The check is `migrationFeatureProblems` in `herp-types/app`.
  📖 The herp-app Readme explains features for app authors: the feature yml, the key `feature` on documents, docks and translations, how an install, an update and the app page choose features, and `feature` on app migrations.
- 13489d2: 🔍 An app can add an entry to the search palette (Cmd+K). While you type, it shows as "<entry>: <your text>". Choosing it opens the app's panel inside the palette, with a button back to the search. Close the palette and the panel keeps working; Cmd+K shows it again within 5 minutes. Later, Cmd+K opens an empty search with the row "Continue: …". A dot on the search field says the panel has something new.
  🔍 Users see the palette entries of an app only when they may read that app (the right "List apps", which a role may limit to some apps).
  🔍 `app.paletteEntry({ name, label, icon?, description?, entry, export? })` in herp-app sends the entry with the registration, like tasks and nodes. The core keeps it on the app record as a `paletteEntry` endpoint and refuses an entry path outside the app's UI root and two entries with one name. The SDK refuses a bad path already when the entry is declared.
  🔍 New route `GET /api/apps/palette-entries` answers the entries of the installed apps the user may read, with the url of each panel bundle. herp-types has `IAppPaletteEntryEndpoint`, `IAppPaletteEntryConfiguration` and `IAppPaletteEntry`.
  🔍 herp-widget has `PalettePanelProps`, the props of a panel: `question`, `appFetch(path, init?)` bound to the app, `notify()`, `close()`, `hide()` (closes the palette and keeps the panel) and `visible`. The web loads the panel with the loader of the app widgets.
  🔍 A palette entry of an app may have a command. Type `/` to list the commands, `/ask` to open its panel, or `/ask some text` to ask at once (it is the first hit, so Enter runs it). While the search starts with `/`, the palette lists only commands.
  🔍 The entries of apps are the first rows of a search (only a calculator result stays above), so Enter runs them. The chip "Apps" lists only them; it and the type chips exclude each other. A command may be typed in any case and in part: `/no text` lists every command it begins.
  🔍 A panel can leave a row "Continue: …" for the browser tab. While the search is empty, the palette lists it at the top and opens the panel again with it.
  🔍 `app.paletteEntry(...)` takes an optional `command`, a short lowercase word (`isValidPaletteCommand` in `herp-types/utils`: a letter, then letters, digits and `-`, at most 24). The SDK and the core refuse a bad one and one used twice by the same app; two apps may share one. `GET /api/apps/palette-entries` returns it.
  🔍 `PalettePanelProps.setResume(label | null)` sets or removes the panel's row "Continue: <label>". The web keeps the labels for the tab in sessionStorage (`herp.palette.resume`, by entry id) and lists only those whose entry the user still gets. `question` is empty when the entry was chosen without text.
  🔍 Palette sources and app entries are ordered by weight, higher lists higher: the source's `weight` (replaces `priority`, which listed lower numbers first) or an item's own `weight`. Built-ins: calculator 900, navigation 400, records 300. `app.paletteEntry(...)` takes an optional `weight`, a whole number from 0 to 800 (`isValidPaletteWeight` in `herp-types/utils`), 500 when empty; the SDK and the core refuse other values and the route returns it.
  🔍 A panel's `close()` goes back to an empty search; the back button keeps the search. Both ask the sources again, so a "Continue" row is never stale. A hidden panel left for more than 5 minutes (counted from the last close of the palette) is unmounted on the next open the way the back button does it, and the search starts empty. The hits of the sources a search does not ask (slash mode) are dropped.
  🔍 `PalettePanelProps` has `via` (`"search"`, `"command"` or `"resume"`: how the entry was chosen) and `openedAt` (when; a new value while the panel is mounted is a new request). The palette stamps each choice of an item with a panel; the host passes both on.
  🔍 A palette source may set `emptyQuery` (it is asked for an empty search, the others are not) and `slashQuery` (while the search starts with `/`, only these sources are asked).
  🔍 A palette source may set `prepare(ctx)`, called each time the palette opens. The app entries use it to read the entries ahead, so the first keystrokes show the app rows at once. The entries stay in react-query's cache for the life of the tab. After a failed read, no keystroke reads them again for a minute; the next opening of the palette does.
  🔍 An arrow key pressed before the results are there keeps the first row chosen, so Enter runs it once the rows come.
  🔍 herp-ui Dialog takes `keepMounted`, as in MUI: the closed content stays mounted and hidden.
  🔍 The example app of herp-app (examples/simple*app) has a palette entry with a small panel written as a plain ES module.
  🐛 A new registration replaces the stored endpoints of an app as a whole. Before, the endpoints were merged by position, so a field the new code left out (an icon, a timeout) stayed, and after a removed or moved endpoint one took fields of the endpoint that stood at its place before.
  🔒 The bundle path of an app widget type and of a palette entry may only hold letters, digits, `.`, `*`, `-`and single slashes, with no`.`or`..`segment. An escaped`%2e%2e`, `?`and`#`are refused. The rule is`isValidWidgetEntry`in`herp-types/utils`.
- 1a6e4a2: 🧩 New `app.documentType(...)`: an app declares the document types it renders with herp-blocks, and the SDK sends them with the registration. A document type is defined with `defineDocumentType` and named `<app name>/<name>`. An app with several renderers declares one for each.
  🧩 `app.documentType` fails when the app starts for what the core would refuse: a name that is not of this app, a name or a hid used twice, one block name for two different blocks.
  🧩 The SDK always sends the block registration, also an empty one. So the core takes back the document types an earlier version of the app registered. An older core ignores the new field.
  🧩 The PDF app registers `pdf.herp.app/document` and the e-mail app `email.herp.app/template`. After the next start of the apps they are listed under `GET /api/blocks/documentTypes`.
  📦 `herp-app` depends on `herp-blocks` now.
- a681616: 🕒 Every user can set an own time zone in the profile. Empty means the time zone of the tenant. Dates and times show in this zone everywhere in the app, no longer in the zone of the browser. A changed zone or language works right after saving the profile, without reloading the page.
  🕒 The date field picks a day in the user's zone, and a changed day keeps the time of day of the stored value.
  🕒 New internal package `herp-times`: the shared time core (zone rule with `UTC` as last fallback, `todayIn`, `dayBounds`, `toInstant`, `toLocal`, `formatInZone` with the date-fns patterns herp uses). It never reads the zone of the process or the browser.
  🕒 herp-app: `const time = await app.time(tenant?)` gives the time functions with the tenant's zone already set. The app needs `Content__system__tenants: read` in its manifest.
  🕒 herp-widget 1.5.0: `herp-times` is a shared module, and the runtime has `useDisplayTimeZone()`. A widget formats dates with both and never with the browser zone.

### Patch Changes

- Updated dependencies [3a647fd]
- Updated dependencies [a0aa87c]
- Updated dependencies [13489d2]
- Updated dependencies [f205a3b]
- Updated dependencies [97b79a2]
- Updated dependencies [f205a3b]
- Updated dependencies [21a928d]
- Updated dependencies [f57bceb]
- Updated dependencies [716faa0]
- Updated dependencies [b9940c2]
- Updated dependencies [96e148c]
- Updated dependencies [a681616]
- Updated dependencies [13489d2]
- Updated dependencies [3e52184]
- Updated dependencies [36fde33]
- Updated dependencies [1c7de18]
- Updated dependencies [89c0f20]
  - herp-types@0.4.0
  - herp-widget@2.0.0
  - herp-blocks@0.2.0
  - herp-connect@1.3.0

## 1.3.3

### Patch Changes

- Updated dependencies [9c4d422]
- Updated dependencies [e1e7186]
- Updated dependencies [f38cdaf]
- Updated dependencies [ced843b]
- Updated dependencies [203d5b2]
  - herp-types@0.3.0
  - herp-connect@1.2.3
  - herp-widget@1.1.1

## 1.3.2

### Patch Changes

- Updated dependencies [8c139d1]
- Updated dependencies [1933813]
- Updated dependencies [75a2814]
- Updated dependencies [92f9773]
- Updated dependencies [75a2814]
- Updated dependencies [cd35744]
- Updated dependencies [6759d10]
  - herp-types@0.2.0
  - herp-widget@1.1.0
  - herp-connect@1.2.2

## 1.3.1

### Patch Changes

- Updated dependencies [9395f38]
  - herp-types@0.1.1
  - herp-connect@1.2.1
  - herp-widget@1.0.3

## 1.3.0

### Minor Changes

- a5885f0: 📖 The "Info" tab on the page of an app shows the readme of the app and the release notes of the version that runs, below the description. When the app ships a documentation, a new tab "Documentation" shows its pages with a page list. Links between the pages open the other page in the tab. After an install without settings the page opens "Documentation" when the app has it.
  🛡️ Text from an app (readme, documentation, release notes) never reaches herp menus, workflow triggers or mentions. Links go out only as http(s) in a new tab, and images show only when the app ships them.
  📖 An app can ship a readme (`README.md`, `Readme.md` or `readme.md`, or `readme:` in the manifest) and a documentation folder (`docs/` or `paths.docs`, entry page `docs/index.md`, subfolders allowed). Without `index.md` there is no documentation and no error. A declared readme or docs folder that is missing is a package error, and so is a declared readme outside the app folder. Links and images resolve relative to the page and may not leave the folder. Documentation images are svg, png, jpeg, gif or webp, at most 1 MB each and 50 together.
  📖 New `GET /api/apps/:id/docs` (right "App: read") answers `IAppDocs { readme?, documentation?: { pages }, release?, images }`. For a managed app the core reads the image the container runs (by image id, not by tag). Without a container it reads the local image of the tag, and without that image there are no docs. The answer is cached by the image id, also when the package is broken, and requests at the same time share one read. The docs folder is read only when it has `index.md`, and then only its `*.md` pages, so big screenshots next to them do not break the read. A part that breaks a read limit is left out with a warning, the rest stays. The page reads the docs again on a visit after a minute. An unknown app answers 404. The docs are never part of an install read.
  📖 The SDK answers the readme and the docs on `GET /install/docs` (`loadAppDocs`), read at startup and strict like the release images. `GET /docs` stays free for the app. An external app with an older SDK (404) or one that does not answer shows no docs.
  🧰 herp-types: `docsPathOf`, `readmeCandidatesOf`, `appDocsFromFiles`, `parseAppDocPage` and `splitFrontmatter` in `herp-types/app`, `resolveRelativeRef` and `relativeDirOf` in `herp-types/utils`. `releaseImageRefsOf` takes the folder of the page, `validateReleaseImage` a kind label and a size limit. `parseAppDocPage` finds the first heading with a line scan in linear time and skips code fences.
  🐳 Container runtime: `ContainerInfo` has a new `imageId`, `imageId(image)` tells the id of the local image a tag points at, and `readFiles` takes `{ only }` to keep only some files of a folder. Skipped files do not count against the read limits.
- 3cbb3ea: 📦 SDK: new `app.settings()` reads the settings of the app from herp, with the plain value of each secret. It asks herp on every call, past the GET cache, and keeps nothing, so a value an admin saved in the meantime is there on the next read. Read them when you need them. Keep the values in memory and never put them into the app configuration, because its `save()` writes them to config.json.
  🚦 SDK: a read that does not work throws an `AppSettingsError` with a `reason`. `notInstalled` means no credentials yet or a 401, for example after an uninstall. After a 401 the app is not installed, and reading again does not help. Herp marks the app installed before it starts the container, so a read in `onReady` works already at the first boot. `refused` is a 403, `invalid` a 400 for stored settings that do not fit the schema (the message is the one herp sends and names the setting, never a value), and `failed` is everything else.
  ⏳ SDK: `app.settings()` asks herp once and does not wait. It needs a herp that marks the app installed before it starts the container. An older herp answers 401 at the first boot, then read again later.
  🔔 SDK: new `app.onSettingsChanged(handler)` runs the handler each time an admin saves the settings of the app in herp, also when only a secret changed. Use it to act at once, for example to write a new config for a sidecar. The SDK takes the call on `POST /install/settings-changed` only when it is signed with the api key the app holds now and the date is at most five minutes old. It answers 401 to anything else. The signature proves that the caller holds this key, not more. `POST /install` still takes new credentials without a check, so keep the core-facing port inside the core's network. The call carries no value, so read them in the handler with `app.settings()`. The SDK answers at once and runs the handlers after that. A handler that throws is logged. Herp does not try again, so read the settings at start as well.
  🧩 SDK: the type of `app.settings<T>()` can now be an interface, not only a type alias.
  🗄️ herp-connect: `rest.get(path, params, { cache: false })` reads past the GET cache and does not put the answer into it.
- 3cbb3ea: 🧭 SDK: new `app.sidecar(name)` says where a sidecar the core started for the app is reached, as `{ host, port, url }`. It reads `HERP_SIDECAR_<NAME>_HOST` and `_PORT`, so an app does not build these names itself. When the core did not start the sidecar, for example when an admin switched it off or the app runs as a local dev process, it returns nothing and the app can fall back to a setting. A name the manifest does not declare throws. `sidecarAddress(name, env)` does the same for code without a `HerpApp`. The pdf app uses it now.

### Patch Changes

- Updated dependencies [61e0081]
- Updated dependencies [a5885f0]
- Updated dependencies [a5885f0]
- Updated dependencies [66a8734]
- Updated dependencies [a5885f0]
- Updated dependencies [a5885f0]
- Updated dependencies [a5885f0]
- Updated dependencies [5cee604]
- Updated dependencies [3cbb3ea]
  - herp-types@0.1.0
  - herp-connect@1.2.0
  - herp-widget@1.0.2

## 1.2.0

### Minor Changes

- 🌐 The manifest can ask for a public api through herp Cloud with `publicApi: { prefix: <name> }`: 1 to 32 lowercase letters, digits and inner hyphens, not a name herp keeps for itself. The operator grants it in the install or update review.

## 1.1.0

### Minor Changes

- 3932320: 🏢 A node's execute handler runs in the job's tenant the core forwards (`request.tenant`): every herp-connect call inside it goes there without being told.
- 1eb8903: 🧷 `app.node({ outputSchemaFrom: { result: "outputSchema" } })` gives an output the fields of a `schema` setting: the designer offers them as pills under `result`.
- eebd112: 🪪 With `actAsUser: true` in the manifest (granted by the operator in the install or update review), a node's handler gets `request.userToken`, and `app.userConnector(request)` gives a route or a node a connector acting as the user — with that user's data rights, no administration except through workflows it starts, which run as the user.

### Patch Changes

- Updated dependencies [eebd112]
- Updated dependencies [3932320]
- Updated dependencies [6d05389]
  - herp-connect@1.1.0
  - herp-types@0.0.2
  - herp-widget@1.0.1

## 1.0.3

### Patch Changes

- Updated dependencies [ab5e080]
  - herp-connect@1.0.1

## 1.0.2

### Patch Changes

- 739b579: 🧩 The `app` settings namespace defaults to an empty object, so an app reading its own settings no longer crashes on a fresh installation whose config carries only the connection the core wrote. The dead `app.id` is gone from the configuration type.

## 1.0.1

### Patch Changes

- 🔌 **Expose an app to the outside.** App developers declare the ports their app serves in its `manifest.yml`, and admins map each one to a host port from the app's management view — so services such as WebDAV file access can be reached directly instead of only through the core.
