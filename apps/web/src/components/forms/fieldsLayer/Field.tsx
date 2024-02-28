import React, { useCallback, useMemo, useState } from "react";
import { IField, IFieldWidget } from "../../fields/IFields";
import { FieldPath } from "../../menus/IMenu";
import { useFormDispatch, useFormState } from "../formContext/FormContext";
import { capitalizeFirstLetter, getHid, isOfType } from "../../../utils/helper";
import { IFieldMultiple } from "../../fields/types/IFieldMultiple";
import { IFormFieldState, IFormOverrides, IFormState } from "../IForm";
import fieldInputWidgets, { getInputWidgetById } from "../../fields/inputWidgets";
import { useEffect } from "react";
import { useLayoutFormInfoDispatch } from "../../layout/LayoutFormInfoContext";
import { IFieldReference } from "../../fields/types/IFieldReference";
import FieldReferenceUser from "../../fields/inputWidgets/reference/FieldReferenceUser";
import defaultValuesFromSchema from "../../../utils/defaultValuesFromSchema";
import { IFieldBlock } from "../../fields/types/IFieldBlock";
import { ISchema } from "../../fields/ISchema";
import { Box, Button, Tooltip } from "@mui/material";
import DataObjectIcon from '@mui/icons-material/DataObject';
import DataInput from "../../fields/dataInputField/DataInput";
import CreateIcon from '@mui/icons-material/Create';
import { t } from "../../translation/Translation";
import PatternParser from "../../../app/dataContext/patternParser/PatternParser";

type Props = {
    fieldName: string;
    field: IField;
    path?: FieldPath;
    overrides?: IFormOverrides;
    widget?: IFieldWidget;
}

/**
 * Renders a field
 * @param props 
 * @returns 
 */
function Field (props: Props) {
    const { renderedFields, debug, formConfiguration } = useFormState();
    const path = useMemo(() => props.path ? props.path : [], [props.path]) ;

    // only if everything is available the FieldRenderer will be called. A field can be disappear by removing a multiple document.
    // this can than be lead into data loss of renderedFields and causes errors. Thats why we have to check the data availability here.
    if (renderedFields[path.join(".")]) {
        return <FieldRenderer 
            {...props} 
            fieldState={renderedFields[path.join(".")]}
            debug={debug}
            formConfiguration={formConfiguration}
        />
    }

    return null;
}

type PropsRenderer = {
    fieldState: IFormFieldState;
    debug: boolean;
    formConfiguration: IFormState["formConfiguration"];
} & Props;

/**
 *  Field Render component that chooses the field widget based on the fields configuration.
 * @param props 
 * @returns 
 */
 const FieldRenderer = React.memo(function (props: PropsRenderer) {
    const { field, fieldState, debug, formConfiguration, overrides, widget  } = props;
    const path = useMemo(() => props.path ? props.path : [], [props.path]) ;
    const dispatch = useFormDispatch();
    const layoutFormInfoDispatch = useLayoutFormInfoDispatch();
    const [dataInputMode, setDataInputMode] = useState(formConfiguration.allowDataInput ? new PatternParser().hasPattern(String(fieldState.value)) ? true : false : false);

    // Send Value Change to Context
    const onChange = useCallback((value: unknown, pathOverwrite?: FieldPath) => {
        if (field.fieldType === "block") {
            const selectedKey = value && typeof value === "string" ? value : undefined;
            dispatch({
                type: "SET_BLOCK",
                source: "local",
                fieldPath: pathOverwrite ? pathOverwrite : path,
                selectedKey,
            });

            let itemField = field.items;
            if (selectedKey && isOfType<IFieldBlock>(itemField, "fieldType", "block")) {
                const defaultBlockValues = defaultValuesFromSchema({default: itemField.fields[selectedKey]} as ISchema);
                dispatch({
                    type: "SET_VALUE",
                    fieldPath: [...pathOverwrite ? pathOverwrite : path, selectedKey],
                    source: "local",
                    value: defaultBlockValues.default,
                })
            }
            return;
        }
        
        dispatch({
            type: "SET_VALUE", 
            source: "local",
            fieldPath: pathOverwrite ? pathOverwrite : path, 
            value
        });
    }, [dispatch, field.fieldType, path, field.items]);

    const onBlur = useCallback((value: unknown) => {
        dispatch({type: "TOUCHED", fieldPath: path});
        dispatch({type: "SET_FOCUS", fieldPath: [], source: "local"});
    }, [path, dispatch]);

    const onFocus = useCallback(() => {
        dispatch({type: "SET_FOCUS", fieldPath: path, source: "local"});
    }, [dispatch, path]);


    useEffect(() => {
        layoutFormInfoDispatch({type: "ADD_PATH", pathId: path.join(".")});
    });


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

    const debugging = debug
    ? <div>
        <span>Path: {path?.join(".")}  | </span>
        <span>{fieldState.changed ? "Changed" : "Unchanged"}  | </span>
        <span>{fieldState.touched ? "Touched" : "Untouched"}  | </span>
        <span>{fieldState.errorShow ? "Errors visible" : "Errors hidden"}   | </span>
        <span>{fieldState.error ? "Error: " + fieldState.error : "No Errors"} | </span>
        <span>{"SchemaPath: " + fieldState.schemaPath.join(".")} | </span>
        <span>Widget: {InputWidgetComponent.name} </span>
    </div>
    : null;

    return <Box
        display={"flex"}
    >
        <Box flex={1}>
            {!dataInputMode && <InputWidgetComponent
                {...fieldState}
                id={field._hid}
                key={field._hid}
                field={field}
                value={fieldState.value as string}
                onChange={onChange}
                onBlur={onBlur}
                path={path}
                onFocus={onFocus}
                focusingUsers={fieldState.focus}
                editedUsers={fieldState.edits}
                widget={widget}
                formConfiguration={formConfiguration}
                overrides={overrides}
            />}
            {dataInputMode && <DataInput
                onChange={onChange}
                value={fieldState.value as string}
                acceptData={field}
                label={t(field.label)}
                helperText={field.description}
            />}
        </Box>
        { formConfiguration.allowDataInput && <Box sx={{mt: 2}}>
            <Button variant="outlined" onClick={() => setDataInputMode(mode => !mode)}>
                {dataInputMode ? <Tooltip title={t("Change to static input")}><CreateIcon /></Tooltip> : <Tooltip title={t("Change to dynamic input")}><DataObjectIcon /></Tooltip>}
            </Button>
        </Box>}
        {debugging}
    </Box>
})

export default React.memo(Field);