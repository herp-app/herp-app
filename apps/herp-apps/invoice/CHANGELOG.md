# herp-app-invoice

## 0.2.1

### Patch Changes

- Updated dependencies [41f6d5f]
- Updated dependencies [50ed67b]
- Updated dependencies [8fe57e2]
- Updated dependencies [49de800]
  - herp-types@0.5.0
  - herp-app@1.4.2
  - herp-connect@1.3.2

## 0.2.0

### Minor Changes

- 2aeabfd: 🇩🇪 The invoice app speaks German: it ships the German texts of its invoice page, form, list, fields, menus, workflows, workflow nodes and tasks. Words other apps translate too keep their German there, for example "Anzahl" and "Stückpreis".
  New `config/translation.invoice.de.yml`. A spec fails when a text of the config, the manifest, a workflow node or a task has no German text, and when a German text is no longer used.

## 0.1.1

### Patch Changes

- 👁️ A form whose record has a page shows a "View" button before "Save" and "Save & back". It opens the page without saving. The menus that open a record page are named "View" now, they were named "Show".
- Updated dependencies [ebe0118]
  - herp-connect@1.3.1
  - herp-app@1.4.1
