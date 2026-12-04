# herp-app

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
