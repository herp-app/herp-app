import type { IFormDesignerFieldConfiguration } from "./FormDesignerContext";
import type { IFieldBlock, IFieldDocument, IFieldMultiple, IFieldReference } from "herp-types";
import { Box, IconButton } from "@mui/material"
import { useState } from "react";
import fieldInputWidgets, { getInputWidgetById } from "../../../../components/fields/inputWidgets";
import FieldReferenceUser from "../../../../components/fields/inputWidgets/reference/FieldReferenceUser";
import { capitalizeFirstLetter, getHid, isOfType } from "../../../../utils/helper";
import { useFormDesignerDispatch, useFormDesignerState } from "./FormDesignerContext";
import DeleteIcon from '@mui/icons-material/Delete';
import { SYSTEM_FIELD_NAMES } from "./FormDesignerSidbarExistingField";
import FieldDocumentDesignerWidget from "./fieldDesignerWidgets/FieldDocumentDesignerWidget";
import FieldBlockDesignerWidget from "./fieldDesignerWidgets/FieldBlockDesignerWidget";

type Props = {
    element: IFormDesignerFieldConfiguration;
}

export default function FormDesignerFieldPreview(props: Props) {
    const {element} = props;
    const dispatch = useFormDesignerDispatch();
    const {editFieldById, designerMode} = useFormDesignerState();
    
    const field = element.configuration;
    if (!field) {
        return null;
    }

    const isSelected = editFieldById === element.id;

    const isSystemField = SYSTEM_FIELD_NAMES.includes(field.name);

    const selectField = (e: React.MouseEvent) => {
        e.stopPropagation();
        if (designerMode !== "fields") return;
        if (isSystemField) return;

        dispatch({
            type: "EDIT_FIELD",
            id: element.id,
        });
    }

    const selectToDelete = (e: React.MouseEvent<HTMLButtonElement>) => {
        e.preventDefault();
        e.stopPropagation();

        dispatch({
            type: "ELEMENT_DELETE",
            id: element.id,
        })
    }

    return  <Box
            onClick={selectField}
            sx={{
                borderRadius: "3px",
                background: isSelected ? "rgba(0,0,0,0.2)" : "none",
                position: "relative",
                cursor: designerMode === "fields" ? "pointer" : "default",
                ":hover > .actionBox": {
                    opacity: 1,
                }
            }}
        >
            {designerMode === "fields" && <Box
                sx={{
                    position: "absolute",
                    zIndex: 999,
                    right: 0,
                    top: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    opacity: 0,
                }}
                className={"actionBox"}
            >
                    <IconButton size="small" onClick={selectToDelete}>
                        <DeleteIcon />
                    </IconButton >
                </Box>}

            {isOfType<IFormDesignerFieldConfiguration<IFieldDocument>>(props.element, (elem) => elem.configuration.fieldType === "document") && <>
                <FieldDocumentDesignerWidget {...props} element={props.element} />
            </>}

            {isOfType<IFormDesignerFieldConfiguration<IFieldBlock>>(props.element, (elem) => elem.configuration.fieldType === "block") && <>
                <FieldBlockDesignerWidget {...props} element={props.element} />
            </>}

            {!["document", "block"].includes(field.fieldType) && <WidgetSelector {...props} />}
        </Box>
}



function WidgetSelector(props: Props) {
    const {element} = props;
    const [fieldValue, setFieldValue] = useState<unknown>();
    
    const field = element.configuration;
    if (!field) {
        return null;
    }

    const widget = field.defaultInputWidget;

    // Special cases for field types with deeper ui integration:

    // Load the default widget
    let InputWidgetComponent = fieldInputWidgets.FieldDefaultDefault;
    const widgetPrefix = "Field";
    const fieldType = capitalizeFirstLetter(field.fieldType);

    // load the default widget of the field type
    if (fieldInputWidgets.hasOwnProperty(widgetPrefix + fieldType + "Default")) {
        InputWidgetComponent = fieldInputWidgets[widgetPrefix + fieldType + "Default"];
    }

    // Special Case: Reference Field references to user => switch default widget
    if (isOfType<IFieldReference>(field, "fieldType", "reference")) {
        if (field.reference.type === "Content__system__users") {
            InputWidgetComponent = FieldReferenceUser;
        }
    }
    
    if (widget && widget.widgetType) {
        const widgetComponent = getInputWidgetById(getHid(widget.widgetType));
        if (widgetComponent) {
            InputWidgetComponent = widgetComponent;
        }
    }

    // If field is a mutliple field try to find a multiple field input widget based on the items fieldType
    if (isOfType<IFieldMultiple>(field, "items") && field.fieldType === "multiple" && !field.items.defaultInputWidget) {
        const itemFieldType = capitalizeFirstLetter(field.items.fieldType);

        if (fieldInputWidgets.hasOwnProperty(widgetPrefix + fieldType + itemFieldType + "Default")) {
            InputWidgetComponent = fieldInputWidgets[widgetPrefix + fieldType + itemFieldType + "Default"];
        }

        // Special Case: Reference Field references to user => switch default widget
        if (isOfType<IFieldReference>(field.items, "fieldType", "reference")) {
            if (field.items.reference.type === "Content__system__users") {
                InputWidgetComponent = FieldReferenceUser;
            }
        }
    }

    return  <InputWidgetComponent
                id={field.name}
                key={field.name}
                field={field}
                widget={widget}
                onChange={(value: unknown) => setFieldValue(value)}
                value={fieldValue}
                onBlur={() => {}}
                onFocus={() => {}}
                formConfiguration={{mode: "create"}}
            />
}