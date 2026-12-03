import type { IField } from "herp-types";
import { getDisplayWidgetById } from "./index";
import { getAppDisplayWidget } from "../appWidgets/AppWidgetDisplay";
import { refineListDisplayWidget, resolveDefaultDisplayWidget, type DisplayWidgetComponent } from "./resolveDefaultDisplayWidget";

/**
 * @file Which display widget a field gets: the default of its type, or the widget its
 * configuration names (`widgetTypeHid`), an app-provided one through the app wrapper. A list
 * shown by the generic list widget gets the list default of its items' type instead
 * (`FieldMultiple<Item>Default`, a list of users the users widget). Any other configured widget
 * stays, so a widget may sit on a list of any item type.
 */
export function displayWidgetFor(field: IField, widgetTypeHid: string | undefined): DisplayWidgetComponent {
    let component = resolveDefaultDisplayWidget(field);
    if (widgetTypeHid) {
        // A hid the static registry does not know is an app-provided widget type (or a stale
        // hid): the app wrapper loads the bundle, or falls back to the default widget.
        component = getDisplayWidgetById(widgetTypeHid) ?? getAppDisplayWidget(widgetTypeHid);
    }
    // The items default only refines the generic list widget, reached by default or by configuration.
    return refineListDisplayWidget(component, field);
}
