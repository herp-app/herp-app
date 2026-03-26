import type { FieldPath, IField, IFieldBlock, IFieldMultiple, IFieldReference, IFieldWidget, IFormFieldState, IFormState, ISchema } from "herp-types";
import type { IFormOverrides } from "../FormInterfaces";
import React, { useCallback, useMemo, useState } from "react";
import { useFormDispatch, useFormState } from "../formContext/FormContext";
import { capitalizeFirstLetter, getHid, isOfType } from "../../../utils/helper";
import fieldInputWidgets, { getInputWidgetById } from "../../fields/inputWidgets";
import { useEffect } from "react";
import { useLayoutFormInfoDispatch } from "../../layout/LayoutFormInfoContext";
import FieldReferenceUser from "../../fields/inputWidgets/reference/FieldReferenceUser";
import defaultValuesFromSchema from "../../../utils/defaultValuesFromSchema";
import { Box, Button, Tooltip } from "@mui/material";
import DataObjectIcon from '@mui/icons-material/DataObject';
import DataInput from "../../fields/dataInputField/DataInput";
import CreateIcon from '@mui/icons-material/Create';
import { useT } from "../../translation/Translation";
import PatternParser from "../../../app/dataContext/patternParser/PatternParser";
import { getFieldSettingsBySchemaPath } from "../formContext/getFieldSettings";
import { getUntrackedObject } from "react-tracked";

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
    const fieldPath = path.join(".");
    const currentFieldState = renderedFields[fieldPath];
    const fieldStateSnapshot = currentFieldState ? ((getUntrackedObject(currentFieldState as object) ?? currentFieldState) as IFormFieldState) : undefined;

    // only if everything is available the FieldRenderer will be called. A field can be disappear by removing a multiple document.
    // this can than be lead into data loss of renderedFields and causes errors. Thats why we have to check the data availability here.
    if (fieldStateSnapshot) {
        return <FieldRenderer 
            {...props} 
            fieldState={fieldStateSnapshot}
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
    const t = useT();
    const { fieldState, debug, formConfiguration, overrides, widget  } = props;
    const { schema } = useFormState();
    const field = useMemo(
        () => {
            const resolved = getFieldSettingsBySchemaPath(schema, fieldState.schemaPath) ?? props.field;
            return (getUntrackedObject(resolved as object) ?? resolved) as IField;
        },
        [fieldState.schemaPath, props.field, schema],
    );
    const path = useMemo(() => props.path ? props.path : [], [props.path]) ;
    const dispatch = useFormDispatch();
    const layoutFormInfoDispatch = useLayoutFormInfoDispatch();
    const [dataInputMode, setDataInputMode] = useState(formConfiguration.allowDataInput ? new PatternParser().hasPattern(String(fieldState.value)) ? true : false : false);
    const effectiveWidget = widget ?? field.defaultInputWidget;

    // Send Value Change to Context
    const onChange = useCallback((value: unknown, pathOverwrite?: FieldPath) => {
        if (field.fieldType === "block") {
            const selectedKey = value && typeof value === "string" ? value : undefined;
            dispatch({
                type: "SET_BLOCK",
                fieldPath: pathOverwrite ? pathOverwrite : path,
                selectedKey,
            });

            let itemField = field.items;
            if (selectedKey && isOfType<IFieldBlock>(itemField, "fieldType", "block")) {
                const defaultBlockValues = defaultValuesFromSchema({default: itemField.fields[selectedKey]} as ISchema);
                dispatch({
                    type: "SET_VALUE",
                    fieldPath: [...pathOverwrite ? pathOverwrite : path, selectedKey],
                    value: defaultBlockValues.default,
                })
            }
            return;
        }
        
        dispatch({
            type: "SET_VALUE", 
            fieldPath: pathOverwrite ? pathOverwrite : path, 
            value
        });
    }, [dispatch, field.fieldType, path, field.items]);

    const onBlur = useCallback((value: unknown) => {
        dispatch({type: "TOUCHED", fieldPath: path});
        dispatch({type: "SET_FOCUS", fieldPath: []});
    }, [path, dispatch]);

    const onFocus = useCallback(() => {
        dispatch({type: "SET_FOCUS", fieldPath: path});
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
    
    if (effectiveWidget && effectiveWidget.widgetType) {
        const widgetComponent = getInputWidgetById(getHid(effectiveWidget.widgetType));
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

    // Custom component override by field path
    if (overrides?.componentByPath) {
        const pathStr = path.join(".");
        for (let i = overrides.componentByPath.length - 1; i >= 0; i--) {
            const [pattern, Component] = overrides.componentByPath[i];
            if (pattern.test(pathStr)) {
                InputWidgetComponent = Component;
                break;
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
                widget={effectiveWidget}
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
