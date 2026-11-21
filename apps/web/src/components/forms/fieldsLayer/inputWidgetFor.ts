import type { IField, IFieldMultiple, IFieldReference } from "herp-types";
import { capitalizeFirstLetter, isOfType } from "../../../utils/helper";
import fieldInputWidgets, { getInputWidgetById } from "../../fields/inputWidgets";
import { getAppInputWidget } from "../../fields/appWidgets/AppWidgetInput";
import FieldReferenceUser from "../../fields/inputWidgets/reference/FieldReferenceUser";
import type { InputWidgetComponent } from "../../fields/inputWidgets/resolveDefaultInputWidget";

/**
 * @file Which input widget a field gets: the default of its type (`Field<Type>Default`, a user
 * reference the user picker), a list the default of its items' type (`FieldMultiple<Item>Default`)
 * while its items name no widget, and above all the widget its configuration names (`widgetTypeHid`,
 * from the field's default widget or the form slot), an app-provided one through the app wrapper.
 */
export function inputWidgetFor(field: IField, widgetTypeHid: string | undefined): InputWidgetComponent {
    let component: InputWidgetComponent = fieldInputWidgets.FieldDefaultDefault;
    const fieldType = capitalizeFirstLetter(field.fieldType);
    if (Object.prototype.hasOwnProperty.call(fieldInputWidgets, `Field${fieldType}Default`)) {
        component = fieldInputWidgets[`Field${fieldType}Default`];
    }
    if (isOfType<IFieldReference>(field, "fieldType", "reference") && field.reference.type === "Content__system__users") {
        component = FieldReferenceUser;
    }
    if (widgetTypeHid) {
        // A hid the static registry does not know is an app-provided widget type (or a stale
        // hid): the app wrapper loads the bundle, or falls back to the default widget.
        component = getInputWidgetById(widgetTypeHid) ?? getAppInputWidget(widgetTypeHid);
    }
    // A list's default by its items' type is a default too: the widget the configuration names wins.
    if (!widgetTypeHid && isOfType<IFieldMultiple>(field, "items") && field.fieldType === "multiple" && typeof field.items === "object" && !field.items.defaultInputWidget) {
        const itemFieldType = capitalizeFirstLetter(field.items.fieldType);
        if (Object.prototype.hasOwnProperty.call(fieldInputWidgets, `Field${fieldType}${itemFieldType}Default`)) {
            component = fieldInputWidgets[`Field${fieldType}${itemFieldType}Default`];
        }
        if (isOfType<IFieldReference>(field.items, "fieldType", "reference") && field.items.reference.type === "Content__system__users") {
            component = FieldReferenceUser;
        }
    }
    return component;
}
