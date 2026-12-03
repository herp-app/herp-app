import type { IField, IFieldMultiple, IFieldReference, WidgetLabelPlacement } from "herp-types";
import type React from "react";
import fieldDisplayWidgets from "./index";
import FieldReferenceUser from "./reference/FieldReferenceUser";
import FieldReferenceUsers from "./reference/FieldReferenceUsers";
import { capitalizeFirstLetter, isOfType } from "../../../utils/helper";

/**
 * @file The display widget a field gets by default: the default of its field type, and for a list
 * the list default of its items' type. Kept apart from `displayWidgetFor` and without the app
 * wrapper, so the app wrapper can use both as its fallback with no import cycle. Also the static
 * contract of display widget components: `rendersDocument` (renders a whole document through a
 * Display layout) and `labelPlacement` (the widget's own label-placement default; absent = `inherit`).
 */

export type DisplayWidgetComponent = React.ComponentType<any> & { rendersDocument?: boolean; labelPlacement?: WidgetLabelPlacement }; // eslint-disable-line @typescript-eslint/no-explicit-any

/**
 * The display widget a field type gets when nothing else is configured: `Field<Type>Default`,
 * with the user-reference special case. The starting point of every display resolution and the
 * fallback an app widget renders when its bundle cannot be loaded.
 */
export function resolveDefaultDisplayWidget(field: IField): DisplayWidgetComponent {
    let component: DisplayWidgetComponent = fieldDisplayWidgets.FieldDefaultDefault;
    const key = "Field" + capitalizeFirstLetter(field.fieldType) + "Default";
    if (Object.prototype.hasOwnProperty.call(fieldDisplayWidgets, key)) {
        component = fieldDisplayWidgets[key];
    }
    if (isOfType<IFieldReference>(field, "fieldType", "reference") && field.reference.type === "Content__system__users") {
        component = FieldReferenceUser;
    }
    return component;
}

/**
 * A list shown by the generic list widget gets the list default of its items' type instead
 * (`FieldMultiple<Item>Default`, a list of users the users widget). Any other widget, and a field
 * that is no list, keeps `component`.
 */
export function refineListDisplayWidget(component: DisplayWidgetComponent, field: IField): DisplayWidgetComponent {
    if (component !== fieldDisplayWidgets.FieldMultipleDefault) return component;
    if (!isOfType<IFieldMultiple>(field, "items") || field.fieldType !== "multiple" || typeof field.items !== "object" || !field.items) return component;
    let refined = component;
    const key = `FieldMultiple${capitalizeFirstLetter(field.items.fieldType)}Default`;
    if (Object.prototype.hasOwnProperty.call(fieldDisplayWidgets, key)) {
        refined = fieldDisplayWidgets[key];
    }
    if (isOfType<IFieldReference>(field.items, "fieldType", "reference") && field.items.reference.type === "Content__system__users") {
        refined = FieldReferenceUsers;
    }
    return refined;
}
