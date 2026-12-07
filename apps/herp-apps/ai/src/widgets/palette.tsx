/**
 * @file Entry of the AI app's widget bundle (vite.widgets.config.ts): the panel of the assistant's
 * entry in the search palette, and the widget API it was built against (see HERP_WIDGET_API_VERSION
 * in herp-widget), which the host checks before it renders the panel.
 */

export const widgetApiVersion = "1.6.0";

export { default } from "./chat/AssistantPanel.js";
