import type { IField, IFieldReference } from "herp-types";
import type React from "react";
import fieldDisplayWidgets from "./index";
import FieldReferenceUser from "./reference/FieldReferenceUser";
import { capitalizeFirstLetter, isOfType } from "../../../utils/helper";

export type DisplayWidgetComponent = React.ComponentType<any> & { rendersDocument?: boolean }; // eslint-disable-line @typescript-eslint/no-explicit-any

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
