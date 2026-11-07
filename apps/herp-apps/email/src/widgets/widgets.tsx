/**
 * @file The widget bundle: built by `vite.widgets.config.ts` to build/ui/widgets/widgets.js and served
 * by the app under /widgets. The `fieldWidgetType` documents in config/fieldWidgetTypes/ name these
 * exports; the host refuses the bundle when the widget API major differs from its own.
 */
export { HERP_WIDGET_API_VERSION as widgetApiVersion } from "herp-widget/version";
export { default as mailPreview } from "./MailPreview.js";
export { default as mailBody } from "./MailBody.js";
export { default as mailHtmlBody } from "./MailHtmlBody.js";
export { default as mailAttachmentList } from "./MailAttachmentList.js";
