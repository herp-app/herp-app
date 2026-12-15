/**
 * @file The widget bundle: built by `vite.widgets.config.ts` to build/ui/widgets/widgets.js and served by
 * the app under /widgets. The `fieldWidgetType` document in config/fieldWidgetTypes/ names the export;
 * the host refuses the bundle when the widget API major differs from its own.
 */
export { HERP_WIDGET_API_VERSION as widgetApiVersion } from "herp-widget/version";
export { default as mountTreeInput } from "./MountTreeInput.js";
