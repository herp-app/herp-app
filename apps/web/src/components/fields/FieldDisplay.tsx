import { IFieldsDisplayWidgetProps, IFieldWidget } from "./IFields";
import fieldDisplayWidgets, { getDisplayWidgetById } from "./displayWidgets";
import { IFieldMultiple } from "./types/IFieldMultiple";
import { getHid, isOfType } from "../../utils/helper";
import { IFieldReference } from "./types/IFieldReference";
import FieldReferenceUser from "./displayWidgets/reference/FieldReferenceUser";
import FieldReferenceUsers from "./displayWidgets/reference/FieldReferenceUsers";

function capitalizeFirstLetter(string: string): string {
    return string.charAt(0).toUpperCase() + string.slice(1);
}


type Props = {

} & IFieldsDisplayWidgetProps<any>;

export default function FieldDisplay (props: Props) {
    const { field, widget: configuration } = props;


    let DisplayWidgetComponent = fieldDisplayWidgets.FieldDefaultDefault;
    const widgetPrefix = "Field";
    const fieldType = capitalizeFirstLetter(field.fieldType);

    // load the default widget of the field type
    if (fieldDisplayWidgets.hasOwnProperty(widgetPrefix + fieldType + "Default")) {
        DisplayWidgetComponent = fieldDisplayWidgets[widgetPrefix + fieldType + "Default"];
    }

    // Special Case: Reference Field references to user => switch default widget
    if (isOfType<IFieldReference>(field, "fieldType", "reference")) {
        if (field.reference.type === "Content__system__users") {
            DisplayWidgetComponent = FieldReferenceUser;
        }
    }

    if (configuration?._hid) {
        const displayWidget = configuration as IFieldWidget;
        const widgetComponent = getDisplayWidgetById(getHid(displayWidget.widgetType));
        if (widgetComponent) {
            DisplayWidgetComponent = widgetComponent;
        }
    }

    // If field is a multiple field try to find a multiple field display widget based on the items fieldType
    if (isOfType<IFieldMultiple>(field, "items") && field.fieldType === "multiple") {
        if (typeof field.items !== "string") {
            const itemFieldType = capitalizeFirstLetter(field.items.fieldType);
    
            if (fieldDisplayWidgets.hasOwnProperty(widgetPrefix + fieldType + itemFieldType + "Default")) {
                DisplayWidgetComponent = fieldDisplayWidgets[widgetPrefix + fieldType + itemFieldType + "Default"];
            }

            // Special Case: Reference Field references to user => switch default widget
            if (isOfType<IFieldReference>(field.items, "fieldType", "reference")) {
                if (field.items.reference.type === "Content__system__users") {
                    DisplayWidgetComponent = FieldReferenceUsers;
                }
            }
        }

        // Check if a custom displayWidget is set for multiple. If yes try to load this one and replace the default
        // if (field.items.viewWidget && field.items.viewWidget.name) {
        //     const itemsDisplayWidget = capitalizeFirstLetter(field.items.viewWidget.name);
        //     if (fieldDisplayWidgets.hasOwnProperty(widgetPrefix + fieldType + itemFieldType + itemsDisplayWidget)) {
        //         DisplayWidgetComponent = fieldDisplayWidgets[widgetPrefix + fieldType + itemFieldType + itemsDisplayWidget];
        //     }
        // }
    }

    return <DisplayWidgetComponent
        {...props}
    />;


}