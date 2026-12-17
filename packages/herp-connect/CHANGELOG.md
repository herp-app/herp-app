# herp-connect

## 1.3.2

### Patch Changes

- 50ed67b: 📖 Every package has a README on npm, with what it is for and an example.
- Updated dependencies [41f6d5f]
- Updated dependencies [50ed67b]
- Updated dependencies [8fe57e2]
- Updated dependencies [49de800]
  - herp-types@0.5.0
  - herp-expressions@0.2.1

## 1.3.1

### Patch Changes

- ebe0118: 🕓 An import that writes side data onto a record, such as price tiers or texts on an article, no longer makes the import user the last editor. The record keeps the editor and save time it had.
  🕓 New `?keepAuditFields=true` on `PUT /api/content/:bundle/:entity/:id`: the update leaves `updatedBy` and `updatedAt` as they are. A value the request sends itself still wins. It needs the permission `Special__content__createdFields` with `update`, otherwise the answer is 403 and nothing is written.
  🕓 herp-connect: `updateRaw` and `update` take `keepAuditFields` in their options. It is sent as `?keepAuditFields=true` in the signed request target, after the other flags.
  🕓 Integrator: new `keepAuditFields: true` under `sync.toHerp` for a table that writes side data onto records another table owns. Every update of the table, rows and aggregated groups, sends the flag. Creates are stamped as before. A run without workflows keeps the flag next to its own. validateSyncTable checks that it is a boolean. The integrator already holds the permission.

## 1.3.0

### Minor Changes

- f57bceb: ✨ Every REST call (`get`, `getBinary`, `post`, `put`, `delete`, and the content calls that take options such as `getRaw`, `listRaw`, `createRaw`, `updateRaw`, `deleteRaw`, and now `getLabel` and `revealSecret` as well) takes an optional `signal` (an `AbortSignal`) in its options. When it fires, the HTTP request is closed and the call rejects with axios' cancel error. A signal that has already fired sends no request. What the server did with a request it already received is not undone.
- b9940c2: 🔕 The integrator has a new task "Sync everything without workflows". It is the same run as "Sync everything", but herp starts no workflow for its writes. It is meant for a nightly rebuild whose derived values are rebuilt afterwards on purpose. The integrator asks for the new permission "Write without starting workflows". Update the app in herp to grant it, on a core that knows the permission.
  🔕 herp-connect: `createRaw`, `create`, `updateRaw`, `update`, `deleteRaw` and `delete` take `skipWorkflowTriggering` in their options. It is sent as `?skipWorkflowTriggering=true` in the signed request target, next to `skipVersion` on an update (new type `ContentWriteOptions`).
  🔕 Integrator: `SyncAllOptions` and `SyncRunOptions` take `skipWorkflowTriggering`. During such a bulk run every create and update goes through `withoutWorkflowTriggering(herp)`, the writes of the table hooks included. A connector without `updateRaw` refuses such a write.

### Patch Changes

- Updated dependencies [3a647fd]
- Updated dependencies [a0aa87c]
- Updated dependencies [13489d2]
- Updated dependencies [21a928d]
- Updated dependencies [716faa0]
- Updated dependencies [96e148c]
- Updated dependencies [13489d2]
- Updated dependencies [36fde33]
- Updated dependencies [1c7de18]
- Updated dependencies [89c0f20]
  - herp-types@0.4.0
  - herp-expressions@0.2.0

## 1.2.3

### Patch Changes

- ced843b: 🐛 herp-connect sends `populateLevel` under the name the API reads. Before, it sent `populateByLevel`, the API dropped it and a read never populated.
  💶 The ordermanagement price loader reads each record unpopulated and uses it in its stored shape. With populated reads every frozen position looked changed, and the price workflow would start itself again and again.
- Updated dependencies [9c4d422]
- Updated dependencies [e1e7186]
- Updated dependencies [f38cdaf]
- Updated dependencies [203d5b2]
  - herp-types@0.3.0

## 1.2.2

### Patch Changes

- Updated dependencies [8c139d1]
- Updated dependencies [1933813]
- Updated dependencies [75a2814]
- Updated dependencies [92f9773]
- Updated dependencies [75a2814]
- Updated dependencies [6759d10]
  - herp-types@0.2.0

## 1.2.1

### Patch Changes

- Updated dependencies [9395f38]
  - herp-types@0.1.1

## 1.2.0

### Minor Changes

- 3cbb3ea: 📦 SDK: new `app.settings()` reads the settings of the app from herp, with the plain value of each secret. It asks herp on every call, past the GET cache, and keeps nothing, so a value an admin saved in the meantime is there on the next read. Read them when you need them. Keep the values in memory and never put them into the app configuration, because its `save()` writes them to config.json.
  🚦 SDK: a read that does not work throws an `AppSettingsError` with a `reason`. `notInstalled` means no credentials yet or a 401, for example after an uninstall. After a 401 the app is not installed, and reading again does not help. Herp marks the app installed before it starts the container, so a read in `onReady` works already at the first boot. `refused` is a 403, `invalid` a 400 for stored settings that do not fit the schema (the message is the one herp sends and names the setting, never a value), and `failed` is everything else.
  ⏳ SDK: `app.settings()` asks herp once and does not wait. It needs a herp that marks the app installed before it starts the container. An older herp answers 401 at the first boot, then read again later.
  🔔 SDK: new `app.onSettingsChanged(handler)` runs the handler each time an admin saves the settings of the app in herp, also when only a secret changed. Use it to act at once, for example to write a new config for a sidecar. The SDK takes the call on `POST /install/settings-changed` only when it is signed with the api key the app holds now and the date is at most five minutes old. It answers 401 to anything else. The signature proves that the caller holds this key, not more. `POST /install` still takes new credentials without a check, so keep the core-facing port inside the core's network. The call carries no value, so read them in the handler with `app.settings()`. The SDK answers at once and runs the handlers after that. A handler that throws is logged. Herp does not try again, so read the settings at start as well.
  🧩 SDK: the type of `app.settings<T>()` can now be an interface, not only a type alias.
  🗄️ herp-connect: `rest.get(path, params, { cache: false })` reads past the GET cache and does not put the answer into it.

### Patch Changes

- Updated dependencies [61e0081]
- Updated dependencies [a5885f0]
- Updated dependencies [a5885f0]
- Updated dependencies [66a8734]
- Updated dependencies [a5885f0]
- Updated dependencies [a5885f0]
- Updated dependencies [a5885f0]
- Updated dependencies [5cee604]
  - herp-types@0.1.0

## 1.1.0

### Minor Changes

- eebd112: 🪪 `connector.asUser(token)` returns a connector whose REST calls act as the user the core's token names (signed with the app's key, uncached, REST only); `connector.appApi(name)` calls another app's api through the core's proxy.
- 3932320: 🏢 Every call goes to a tenant: the one it names, else the tenant of the work in progress (`runInTenant`, which herp-app sets for a workflow node's job), else the installation's default. Writes (create, update, delete) take the `tenant` option like reads, and `tenant: null` reads the default tenant on purpose.
- 6d05389: 🧾 `content.updateRaw(id, content, { skipVersion: true })` and `content.update(...)` save without recording a version (sent as the signed `?skipVersion=true`, the body stays the content). The core refuses it unless the app holds the special permission `Special__content__skipVersion` with update. Existing calls are unchanged; the option type is exported as `ContentUpdateOptions`.

### Patch Changes

- Updated dependencies [58b3e4b]
  - herp-expressions@0.1.0
  - herp-types@0.0.2

## 1.0.1

### Patch Changes

- ab5e080: 🧹 Shared documents create their ids with a fallback when `crypto.randomUUID` is not available (older runtimes, insecure contexts).
