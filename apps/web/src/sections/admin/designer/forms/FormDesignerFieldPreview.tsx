import { Box, IconButton } from "@mui/material"
import { useState } from "react";
import fieldInputWidgets, { getInputWidgetById } from "../../../../components/fields/inputWidgets";
import FieldReferenceUser from "../../../../components/fields/inputWidgets/reference/FieldReferenceUser";
import { IFieldMultiple } from "../../../../components/fields/types/IFieldMultiple";
import { IFieldReference } from "../../../../components/fields/types/IFieldReference";
import { capitalizeFirstLetter, getHid, isOfType } from "../../../../utils/helper";
import { IFormDesignerFieldConfiguration, useFormDesignerDispatch, useFormDesignerState } from "./FormDesignerContext";
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import FieldDocumentDesignerWidget from "./fieldDesignerWidgets/FieldDocumentDesignerWidget";
import { IFieldDocument } from "../../../../components/fields/types/IFieldDocuments";

type Props = {
    element: IFormDesignerFieldConfiguration;
}

export default function FormDesignerFieldPreview(props: Props) {
    const {element} = props;
    const dispatch = useFormDesignerDispatch();
    const {editFieldById } = useFormDesignerState();
    
    const field = element.configuration;
    if (!field) {
        return null;
    }

    const onEdit = editFieldById === element.id;

    const selectToEdit = (e: React.MouseEvent<HTMLButtonElement>) => {
        e.preventDefault();
        e.stopPropagation();

        dispatch({
            type: "EDIT_FIELD",
            id: element.id,
        })
    }

    return  <Box
            sx={{
                borderRadius: "3px",
                background: onEdit ? "rgba(0,0,0,0.2)" : "none",
                position: "relative",
                ":hover > .actionBox": {
                    opacity: 1,
                }
            }}
        >
            <Box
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
                    <IconButton size="small" onClick={selectToEdit}>
                        <EditIcon />
                    </IconButton >
                    <IconButton size="small" >
                        <DeleteIcon />
                    </IconButton >
                </Box>

            {isOfType<IFormDesignerFieldConfiguration<IFieldDocument>>(props.element, (elem) => elem.configuration.fieldType === "document") && <>
                <FieldDocumentDesignerWidget {...props} element={props.element} />
            </>}


            {!["document"].includes(field.fieldType) && <WidgetSelector {...props} />}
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