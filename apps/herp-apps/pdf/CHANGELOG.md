# herp-app-pdf

## 0.2.1

### Patch Changes

- Updated dependencies
  - herp-app@1.2.0

## 0.2.0

### Minor Changes

- 3932320: 🧱 Templates use herp's shared block model: the preview names what is wrong with a template — an unknown block, a missing spacer height, a style the template does not define — above the document, and the PDF still renders.
  🎨 A style token's `background` fills its block, and a spacer takes its style and CSS class like every other block.
  🏢 A tenant without a template of its own uses the default tenant's, with its letterhead and images, also when the workflow does not pass a tenant.
  🧱 Block types, bindings and formats come from the herp-blocks package; the renderer is a map typed by the registry's pdf target.

### Patch Changes

- Updated dependencies [3932320]
- Updated dependencies [1eb8903]
- Updated dependencies [eebd112]
- Updated dependencies [eebd112]
- Updated dependencies [3932320]
- Updated dependencies [6d05389]
  - herp-app@1.1.0
  - herp-connect@1.1.0
  - herp-blocks@0.0.2
  - herp-types@0.0.2
  - herp-widget@1.0.1

## 0.1.6

### Patch Changes

- Updated dependencies [ab5e080]
  - herp-connect@1.0.1
  - herp-app@1.0.3
