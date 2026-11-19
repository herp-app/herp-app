---
"herp-widget": minor
---

dev: 🎨 A widget can style itself with CSS Modules (widget API 1.4.0). `defineWidgetConfig` bundles every `*.module.css` the widget imports into its JS, which injects it into the host once when it loads; no CSS file is left next to the bundle. Class names are scoped to the app (`<app>_<class>_<hash>`, from the package name or the new `appName` option), and the CSS sits in the `herp.widgets` layer after the kit. A plain stylesheet import is refused (it would style the whole host); `herp-ui/styles.css` stays empty. See "Styling a widget" in the README.
dev: 📦 `herp-ui` is an optional peer dependency in the version the host ships; a widget that imports it adds it as a devDependency for its types.
