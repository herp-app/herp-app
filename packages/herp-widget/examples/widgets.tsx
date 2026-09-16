/**
 * One bundle, two widgets: the `fieldWidgetType` documents point at this file with
 * `export: priceInput` and `export: priceDisplay`. A bundle may also export a single `default`.
 */
export { default as priceInput, widgetApiVersion } from "./documentInput.js";
export { default as priceDisplay } from "./documentDisplay.js";
