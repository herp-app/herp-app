import type { FieldPath, IField, IFieldBlock, IFieldMultiple, IFieldReference, IFieldWidget, IFormFieldState, IFormState, ISchema, WidgetLabelPlacement } from "herp-types";
import { FormValidationModes } from "herp-types";
import { resolveLabelPlacement } from "herp-types/utils";
import type { IFormOverrides } from "../FormInterfaces";
import React, { useCallback, useContext, useMemo } from "react";
import { useFormActions, useFormField, useFormConfiguration, useFormDebug, useFormSchema } from "../formContext/FormContext";
import { capitalizeFirstLetter, getHid, isOfType } from "../../../utils/helper";
import fieldInputWidgets, { getInputWidgetById } from "../../fields/inputWidgets";
import { getAppInputWidget } from "../../fields/appWidgets/AppWidgetInput";
import { useEffect } from "react";
import { useSetAtom } from "jotai";
import { addPathAtom } from "../../layout/LayoutFormInfoContext";
import FieldReferenceUser from "../../fields/inputWidgets/reference/FieldReferenceUser";
import defaultValuesFromSchema from "../../../utils/defaultValuesFromSchema";
import { Box } from "@mui/material";
import DataInputWrapper from "./DataInputWrapper";
import { getFieldSettingsBySchemaPath } from "../formContext/getFieldSettings";
import { useResolvedField, useResolvedWidget, extractWidgetHid } from "../../../sections/admin/designer/_shared/field/useResolved";
import resolveDataInputScope from "../../fields/dataInputField/resolveDataInputScope";
import { isFieldInputDisabled } from "../../fields/FieldUtils";
import { FieldReadOnlyContext } from "./FieldReadOnlyContext";
import { FieldPresentationScope, toLabelPlacement, useFieldPresentation } from "../../fields/fieldPresentation";
import { FieldLabelRow } from "../../fields/FieldLabelRow";
import { FactEditCell } from "../../fields/FactEditCell";
import { useT } from "../../translation/Translation";

/**
 * @file A form field: reads the field state from the form, picks the input widget (placement
 * override, field default, field-type default, multiple/user special cases, app widget types, path
 * overrides), wraps it for data input when needed, and places its label — on top (the widget's own
 * label) or in a left label column (`FieldLabelRow`, the widget hides its own label), resolved like
 * display fields: instance setting > widget type default (static on the component) > container
 * proposal > system default, `fact` forcing top; in a key-facts cell (`fact`) the input sits in a
 * FactEditCell, which shows the label when the widget can hide its own. Components without the static cannot hide their
 * own label and always keep `top`, even against an instance setting. Inside a designer it shows
 * unsaved field and widget edits live.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type FieldWidgetComponent = React.ComponentType<any> & { hasDataInput?: boolean; labelPlacement?: WidgetLabelPlacement };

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
    const path = useMemo(() => props.path ? props.path : [], [props.path]) ;
    const fieldPath = path.join(".");
    const currentFieldState = useFormField(fieldPath);
    const debug = useFormDebug();
    const formConfiguration = useFormConfiguration();
    const fieldStateSnapshot = currentFieldState ? (currentFieldState as IFormFieldState) : undefined;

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
    const { fieldState, debug, formConfiguration, overrides, widget  } = props;
    const schema = useFormSchema();
    const fieldFromSchema = useMemo(
        () => {
            const resolved = getFieldSettingsBySchemaPath(schema, fieldState.schemaPath) ?? props.field;
            return resolved as IField;
        },
        [fieldState.schemaPath, props.field, schema],
    );
    // When this Field is rendered inside a designer
    // (FormDesigner / DisplayDesigner / FieldEdit preview), `useResolvedField`
    // overlays the embedded shape with any pending `field:update` from
    // DesignerSave's change-set. Outside a designer there's no DesignerSave
    // context and the hook falls back to the embedded `fieldFromSchema` —
    // so runtime rendering is unaffected. Same idea for the widget below.
    const resolvedFieldRaw = useResolvedField(String(fieldFromSchema._hid ?? ''), fieldFromSchema);
    const baseField = resolvedFieldRaw ?? fieldFromSchema;
    // For FieldMultiple: items is its own field resource with its own
    // `field:update` entries (e.g. ItemsChooserButton switching the items
    // type). The parent's embedded items copy stays stale until save, so
    // resolve items separately and inline the live version on the field —
    // otherwise the widget-chain below would key off the stale fieldType
    // (e.g. picking FieldMultipleStringDefault for items that were
    // switched to "document").
    const itemsCandidate = (baseField as IFieldMultiple).items;
    const itemsHidForResolve = (itemsCandidate && typeof itemsCandidate === 'object' && '_hid' in itemsCandidate)
        ? String((itemsCandidate as IField)._hid ?? '')
        : '';
    const itemsLoaded = (itemsCandidate && typeof itemsCandidate === 'object' && '_hid' in itemsCandidate)
        ? (itemsCandidate as IField)
        : undefined;
    const resolvedItems = useResolvedField(itemsHidForResolve, itemsLoaded);
    const resolvedField = useMemo<IField>(() => {
        if (!resolvedItems || !itemsHidForResolve) return baseField;
        return { ...baseField, items: resolvedItems } as IField;
    }, [baseField, resolvedItems, itemsHidForResolve]);
    // A field inside a read-only container is read-only as well (see FieldReadOnlyContext): its
    // widget sees the flag it reads, `options.disabled`.
    const insideReadOnly = useContext(FieldReadOnlyContext);
    const field = useMemo<IField>(
        () => insideReadOnly && resolvedField && !resolvedField.options?.disabled
            ? { ...resolvedField, options: { ...(resolvedField.options ?? {}), disabled: true } } as IField
            : resolvedField,
        [resolvedField, insideReadOnly],
    );
    const path = useMemo(() => props.path ? props.path : [], [props.path]) ;
    const formActions = useFormActions();
    const addPath = useSetAtom(addPathAtom);
    // Presentation cascade (read before the defensive early return below).
    const { fieldDesign, labelProposal } = useFieldPresentation();
    const t = useT();
    // Pull the live widget too — config edits via WidgetConfigurator push an
    // `inputWidget:update`, and we want them visible in the canvas preview
    // without a save round-trip.
    const initialWidget = widget ?? (typeof field.defaultInputWidget === 'object'
        ? field.defaultInputWidget as IFieldWidget | undefined
        : undefined);
    const widgetHidForResolve = widget
        ? (typeof widget === 'object' ? String((widget as IFieldWidget)._hid ?? '') : '')
        : (extractWidgetHid(field.defaultInputWidget) ?? '');
    const resolvedWidget = useResolvedWidget(widgetHidForResolve, 'input', initialWidget);
    const effectiveWidget = resolvedWidget ?? widget ?? field.defaultInputWidget;

    // Send Value Change to Context
    const onChange = useCallback((value: unknown, pathOverwrite?: FieldPath) => {
        if (field.fieldType === "block") {
            const selectedKey = value && typeof value === "string" ? value : undefined;
            formActions.setBlock({
                fieldPath: pathOverwrite ? pathOverwrite : path,
                selectedKey,
            });

            let itemField = field.items;
            if (selectedKey && isOfType<IFieldBlock>(itemField, "fieldType", "block")) {
                const defaultBlockValues = defaultValuesFromSchema({default: itemField.fields[selectedKey]} as ISchema);
                formActions.setValue({
                    fieldPath: [...pathOverwrite ? pathOverwrite : path, selectedKey],
                    value: defaultBlockValues.default,
                });
            }
            return;
        }

        formActions.setValue({
            fieldPath: pathOverwrite ? pathOverwrite : path,
            value,
        });
    }, [formActions, field.fieldType, path, field.items]);

    const onBlur = useCallback((value: unknown) => {
        formActions.touched(path);
        formActions.setFocus([]);
    }, [path, formActions]);

    const onFocus = useCallback(() => {
        formActions.setFocus(path);
    }, [formActions, path]);


    // Registers this field with its layout container once per path, not on
    // every render (the registry scans its list on each call).
    useEffect(() => {
        addPath(path.join("."));
    }, [addPath, path]);

    // Per-field DataInput resolution. Kept up here with the other hooks — the
    // defensive early return below would otherwise make these conditional.
    const dataInput = useMemo(
        () => resolveDataInputScope(formConfiguration, overrides, path.join(".")),
        [formConfiguration, overrides, path],
    );
    // Widgets that bring their own DataInput (`hasDataInput`, e.g.
    // FieldStringDefault) read the form configuration directly instead of going
    // through DataInputWrapper. The per-field resolution therefore has to reach
    // them through that object, otherwise a `dataInputByPath` override would
    // only ever apply to wrapper-based widgets.
    const fieldFormConfiguration = useMemo(
        () => ({ ...formConfiguration, allowDataInput: dataInput.allowDataInput, dataInputScope: dataInput.scope }),
        [formConfiguration, dataInput],
    );


    // Defensive guard (after all hooks have run): a parent renderer can
    // hand down an incomplete field descriptor — see FieldDisplay's note.
    // Without this, `capitalizeFirstLetter(undefined)` below crashes the
    // subtree and React's error-boundary retries cascade.
    if (!field || typeof field !== 'object' || !field.fieldType) {
        return null;
    }

    // Load the default widget
    let InputWidgetComponent: FieldWidgetComponent = fieldInputWidgets.FieldDefaultDefault;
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
        // A hid the static registry does not know is an app-provided widget type (or a stale
        // hid): the app wrapper loads the bundle, or falls back to the default widget.
        const widgetTypeHid = getHid(effectiveWidget.widgetType);
        InputWidgetComponent = getInputWidgetById(widgetTypeHid) ?? getAppInputWidget(widgetTypeHid);
    }

    // If field is a mutliple field try to find a multiple field input widget based on the items fieldType
    if (isOfType<IFieldMultiple>(field, "items") && field.fieldType === "multiple" && typeof field.items === "object" && !field.items.defaultInputWidget) {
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

    const { allowDataInput: dataInputEnabled, scope: dataInputScope } = dataInput;

    // A `multiple` field rendered by a COMBINED widget (one that aggregates the
    // array itself, e.g. the user multi-select) keeps that widget for STATIC
    // input. Switching to data-input must not show a single array-level
    // DataInput (which rejects a single-value pill like `currentUser`). Instead
    // the Dynamic branch decomposes into the generic FieldMultipleDefault — each
    // item becomes a normal field with its own per-item dataInput. That
    // decomposed view is itself wrapped, so a further Dynamic toggle exposes the
    // array-level expression. Generic FieldMultipleDefault and widgets with
    // native `hasDataInput` keep the standard wrapper behavior.
    const isCombinedMultiple =
        dataInputEnabled
        && field.fieldType === "multiple"
        && !InputWidgetComponent.hasDataInput
        && InputWidgetComponent !== fieldInputWidgets.FieldMultipleDefault;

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

    // The widget contract's `updating`: the form edits a saved record (see isFieldInputDisabled).
    const updating = fieldFormConfiguration?.mode === FormValidationModes.edit;

    const inputWidget = <InputWidgetComponent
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
        formConfiguration={fieldFormConfiguration}
        overrides={overrides}
        updating={updating}
    />;

    // Dynamic-branch content for a combined multiple widget: the decomposed
    // FieldMultipleDefault, itself wrapped so it keeps a per-item layout plus a
    // further array-level expression toggle.
    const FieldMultipleDefaultWidget = fieldInputWidgets.FieldMultipleDefault as FieldWidgetComponent;
    const dynamicContent = isCombinedMultiple
        ? <DataInputWrapper field={field} value={fieldState.value as string} onChange={onChange} scope={dataInputScope}>
            <FieldMultipleDefaultWidget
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
                formConfiguration={fieldFormConfiguration}
                overrides={overrides}
                updating={updating}
            />
        </DataInputWrapper>
        : undefined;

    const useWrapper = dataInputEnabled && !InputWidgetComponent.hasDataInput;

    // Label placement: an input component without the static cannot hide its own label, so it
    // keeps `top` whatever its instance setting says (else the label would show twice); a
    // key-facts cell is always `top`.
    const labelPlacement = fieldDesign === "fact" || InputWidgetComponent.labelPlacement === undefined
        ? "top"
        : resolveLabelPlacement({
            instance: toLabelPlacement(effectiveWidget?.configuration?.labelPlacement),
            type: InputWidgetComponent.labelPlacement,
            proposal: labelProposal,
        });
    // A key-facts cell shows the label itself when the widget can hide its own.
    const factCell = fieldDesign === "fact";
    const factOwnLabel = factCell && InputWidgetComponent.labelPlacement !== undefined;
    const externalLabel = labelPlacement === "left" || factOwnLabel;

    // `data-field-path` marks the rendered field for tools that let the user point at a field
    // (an app widget's pick mode): the path is unique per instance, the field hid is not.
    // The fields a read-only container holds are read-only too.
    const subtreeReadOnly = isFieldInputDisabled(field, fieldFormConfiguration);

    const body = useWrapper
        ? <DataInputWrapper field={field} value={fieldState.value as string} onChange={onChange} scope={dataInputScope} dynamicContent={dynamicContent}>
            {inputWidget}
        </DataInputWrapper>
        : inputWidget;

    // Nested fields (document/multiple items) never inherit this field's label placement.
    return <FieldReadOnlyContext.Provider value={subtreeReadOnly}><Box data-field-path={path.join(".")}>
        <FieldPresentationScope labelPlacement={labelPlacement} externalLabel={externalLabel}>
            {factCell
                ? <FactEditCell label={factOwnLabel ? t(field.label) : undefined} required={!field.optional} htmlFor={getHid(field._hid)}>{body}</FactEditCell>
                : externalLabel
                    ? <FieldLabelRow mode="edit" label={t(field.label)} required={!field.optional} htmlFor={getHid(field._hid)}>{body}</FieldLabelRow>
                    : body}
        </FieldPresentationScope>
        {debugging}
    </Box></FieldReadOnlyContext.Provider>
})

export default React.memo(Field);
