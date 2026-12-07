# herp-widget

## 1.1.1

### Patch Changes

- Updated dependencies [9c4d422]
- Updated dependencies [e1e7186]
- Updated dependencies [f38cdaf]
- Updated dependencies [203d5b2]
  - herp-types@0.3.0

## 1.1.0

### Minor Changes

- cd35744: 🎨 A widget can style itself with CSS Modules (widget API 1.4.0). `defineWidgetConfig` bundles every `*.module.css` the widget imports into its JS, which injects it into the host once when it loads; no CSS file is left next to the bundle. Class names are scoped to the app (`<app>_<class>_<hash>`, from the package name or the new `appName` option), and the CSS sits in the `herp.widgets` layer after the kit. A plain stylesheet import is refused (it would style the whole host); `herp-ui/styles.css` stays empty. See "Styling a widget" in the README.
  📦 `herp-ui` is an optional peer dependency in the version the host ships; a widget that imports it adds it as a devDependency for its types.

### Patch Changes

- Updated dependencies [8c139d1]
- Updated dependencies [1933813]
- Updated dependencies [75a2814]
- Updated dependencies [92f9773]
- Updated dependencies [75a2814]
- Updated dependencies [6759d10]
  - herp-types@0.2.0

## 1.0.3

### Patch Changes

- Updated dependencies [9395f38]
  - herp-types@0.1.1

## 1.0.2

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

## 1.0.1

### Patch Changes

- herp-types@0.0.2
