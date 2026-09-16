import type { IField, IFieldReference } from "herp-types";
import type React from "react";
import fieldInputWidgets from "./index";
import FieldReferenceUser from "./reference/FieldReferenceUser";
import { capitalizeFirstLetter, isOfType } from "../../../utils/helper";

export type InputWidgetComponent = React.ComponentType<any> & { hasDataInput?: boolean }; // eslint-disable-line @typescript-eslint/no-explicit-any

/**
 * The input widget a field type gets when nothing else is configured: `Field<Type>Default`, with
 * the user-reference special case. The starting point of every input resolution and the fallback
 * an app widget renders when its bundle cannot be loaded.
 */
export function resolveDefaultInputWidget(field: IField): InputWidgetComponent {
    let component: InputWidgetComponent = fieldInputWidgets.FieldDefaultDefault;
    const key = "Field" + capitalizeFirstLetter(field.fieldType) + "Default";
    if (Object.prototype.hasOwnProperty.call(fieldInputWidgets, key)) {
        component = fieldInputWidgets[key];
    }
    if (isOfType<IFieldReference>(field, "fieldType", "reference") && field.reference.type === "Content__system__users") {
        component = FieldReferenceUser;
    }
    return component;
}
