/**
 * @file The widget bundle: built by `vite.widgets.config.ts` to build/ui/widgets/widgets.js and served by
 * the app under /widgets. The `fieldWidgetType` documents in config/fieldWidgetTypes/ name these
 * exports; the host refuses the bundle when the widget API major differs from its own.
 */
export { HERP_WIDGET_API_VERSION as widgetApiVersion } from "herp-widget/version";
export { default as priceInput } from "./PriceInput.js";
export { default as priceDisplay } from "./PriceDisplay.js";
export { default as priceTableInput } from "./PriceTableInput.js";
export { default as priceTableDisplay } from "./PriceTableDisplay.js";
export { CalculatedPriceInput as calculatedPriceInput, CalculatedPriceDisplay as calculatedPriceDisplay } from "./CalculatedPriceWidgets.js";
