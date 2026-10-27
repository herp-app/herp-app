# herp-app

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
