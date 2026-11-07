# herp-connect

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
