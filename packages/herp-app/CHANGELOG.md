# herp-app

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
