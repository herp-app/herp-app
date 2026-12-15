import type { FormActionChange, FormActionRef, FormActionSubmit, FormError } from "./FormAction"
import type { FormCloseRef } from "./formHelper/FormWindowCloseHandler"
import type { FieldPath, HerpId, IDataInputScope, IForm, ISchema, IValues, LabelPlacement, LayoutField, PresentationMode } from "herp-types"
import { isHidOfType } from "herp-types"
import type { IFormConfiguration, IFormOverrides } from "./FormInterfaces"
import React, { useCallback, useContext, useEffect, useMemo, useRef } from "react"
import isEqual from "lodash/isEqual"
import { FormValidationModes } from "herp-types"
import { presentation } from "herp-context"
import { useDataContextSet, useDataContextClear } from "../../app/dataContext/DataContext"
import useDataContextResolver from "../../app/dataContext/useDataContextResolver"
import { withoutUnresolved } from "../../app/dataContext/unresolvedContext"
import { HostContextPublisher } from "../../app/dataContext/HostContextPublisher"
import { usePublishContext } from "../../app/dataContext/usePublishContext"
import { PRESENTATION_SCHEMA, presentationValues } from "../../app/dataContext/presentationContext"
import useConfiguration from "../../utils/useConfiguration"
import { getHid } from "../../utils/helper"
import defaultValuesFromSchema from "../../utils/defaultValuesFromSchema"
import pruneUnresolvedDefaults from "../../utils/pruneUnresolvedDefaults"
import { useAtomValue } from "jotai"
import { userAtom } from "../user/UserContext"
import FormCollaborationEditors from "./collaboration/FormCollaborationEditors"
import FieldsLayer from "./fieldsLayer/FieldsLayer"
import FormAction from "./FormAction"
import { FormProvider } from "./formContext/FormContext"
import FormWindowCloseHandler from "./formHelper/FormWindowCloseHandler"
import { SharedDocumentVersionProvider } from "../../utils/sharedDocumentVersionContext"
import { FormComputeBarrierProvider } from "./formContext/FormComputeBarrier"
import { FieldReadOnlyContext } from "./fieldsLayer/FieldReadOnlyContext"
import { FieldPresentationBoundary } from "../fields/fieldPresentation"
import { AppliesOnChangeContext, resolveAppliesOnChange } from "./appliesOnChange"

/**
 * @file A form: seeds its field state from the values or the schema defaults (expressions resolved
 * against the data context), publishes its values as `formValues`, its `contextSchema` as
 * `hostContext` and its presentation mode (`edit` / `create`, none for search) as `presentation`,
 * and renders the fields with the submit action inside the presentation boundary of the form's
 * host default (label placement). Its close guard is armed for a collaboration
 * session or a host that closes it through the close ref; in a tab it can save the form through its
 * action ("Save changes?", UnsavedChangesProvider). It tells its widgets whether a change
 * applies at once or is saved later (`appliesOnChange`, see appliesOnChange.tsx).
 */

type Props = {
    schema: ISchema;
    name: string;
    hid: HerpId;
    layouts?: LayoutField;
    values?: IValues;
    onSubmit?: FormActionSubmit;
    onChange?: FormActionChange;
    /** false hides the built-in Save button — for hosts that persist through
     *  onChange (e.g. designer sidebars). Default: shown, unless the caller
     *  takes the action through `actionRef` and saves by itself. */
    showSaveButton?: boolean;
    actionRef?: React.Ref<FormActionRef>;
    closeRef?: React.Ref<FormCloseRef>;
    collaborationId?: string;
    formCollaborationEditorsWrapper?: (props: {children: React.ReactElement}) => React.ReactElement;
    configuration?: Partial<IFormConfiguration>;
    overrides?: IFormOverrides;
    onErrors?: (errors: FormError[]) => void;
    contextKey?: string;
    allowDataInput?: boolean;
    dataInputScope?: IDataInputScope;
    /**
     * When `false`, the Form does NOT publish its values + schema into the
     * global `useDataContextSet` chain. Used by settings sub-forms (e.g.
     * `TextElementSettings`, `DisplayElementSettings`) — their values are
     * editor-internal and would otherwise leak into the data-input pill
     * picker under the same `formValues` key the surrounding runtime form
     * uses. Defaults to `true` for compatibility.
     */
    publishContext?: boolean;
    resetSignal?: number;
    /**
     * Schema defaults (`field.defaultValue`) seed the form only when it opens
     * WITHOUT values. Hosts editing an EXISTING record whose value map is
     * legitimately empty (e.g. the attribute values of a variant after every
     * attribute was cleared) pass `false` — otherwise a cleared value would
     * reappear as its default on every reopen. Default: `true`.
     */
    applySchemaDefaults?: boolean;
    /** Wraps each top-level field row (passthrough to FieldsLayer) — e.g. to
     *  append a per-row remove button. Nested layers are not affected. */
    fieldWrapper?: (props: { children: React.ReactElement, path: FieldPath }) => React.ReactElement;
    /** Host presentation default that wins over the form config's `defaultLabelPlacement` — for a
     *  designer preview that renders one field of another host, so the field shows the label
     *  placement that host, slot and placement propose. */
    hostPresentation?: { labelPlacement?: LabelPlacement };
    /** Whether a change takes effect at once (a boolean then shows as a switch) or is saved later
     *  (a checkbox). Unset: later with an `onSubmit`, else the enclosing form's way, else at once.
     *  Set it where that guess is wrong, e.g. an autosaving form or a preview of a record form. */
    appliesOnChange?: boolean;
}

const FormCollaborationEditorsDefaultWrapper = (props: {children: React.ReactElement}) => <>{props.children}</>;

export default function Form(props: Props) {
    const { schema, name, hid, layouts, values: valuesProp, onSubmit, onChange, onErrors, actionRef, closeRef, collaborationId, formCollaborationEditorsWrapper, configuration, overrides, contextKey, allowDataInput, dataInputScope, publishContext = true, resetSignal, showSaveButton, fieldWrapper, applySchemaDefaults = true, hostPresentation, appliesOnChange: appliesOnChangeProp} = props;

    // The form's own handle on its action, through which the tab's "Save changes?" question saves
    // it; the caller's `actionRef` gets the same handle.
    const ownActionRef = useRef<FormActionRef>(null);
    const mergedActionRef = useCallback((instance: FormActionRef | null) => {
        (ownActionRef as React.MutableRefObject<FormActionRef | null>).current = instance;
        if (typeof actionRef === "function") actionRef(instance);
        else if (actionRef) (actionRef as React.MutableRefObject<FormActionRef | null>).current = instance;
    }, [actionRef]);
    const user = useAtomValue(userAtom);
    const enclosingAppliesOnChange = useContext(AppliesOnChangeContext);
    const appliesOnChange = resolveAppliesOnChange({ explicit: appliesOnChangeProp, hasSubmit: !!onSubmit, enclosing: enclosingAppliesOnChange });
    const FormCollaborationEditorsWrapper = formCollaborationEditorsWrapper ? formCollaborationEditorsWrapper : FormCollaborationEditorsDefaultWrapper; // memo function to stop remounting on each rerender!
    const [setContext ]= useDataContextSet(contextKey ? contextKey : "formValues");
    const clearContext = useDataContextClear(contextKey ? contextKey : "formValues");

    // A host may pass a new but equal `values` object on every render (FormSection does, and a tab
    // switch renders it again). Keep the last one while the content is the same: otherwise the start
    // values below are published again over the user's unsaved change in `formValues`.
    const stableValues = useRef(valuesProp);
    if (!isEqual(stableValues.current, valuesProp)) stableValues.current = valuesProp;
    const values = stableValues.current;

    // Publish the form's config-declared `contextSchema` as `hostContext`, so it
    // works wherever a content form is rendered (section, modal, reference
    // picker) — not just the section loaders. Real content forms only
    // (publishContext + a `Form.` hid); synthetic settings sub-forms are skipped.
    // The config is already in the react-query cache from the caller → no fetch.
    const formHid = getHid(hid);
    const isContentForm = publishContext !== false && isHidOfType(formHid, 'Form');
    const { data: formConfig } = useConfiguration<IForm>(isContentForm ? '/forms/' + formHid : undefined);

    // Schema-derived defaults may carry expressions — e.g. an assortment field
    // defaulting to `{{context(currentTenant:/currentTenant)}}`. They are
    // resolved against the data-context chain before they reach the form;
    // loaded values are never touched (only the defaults branch resolves).
    const hasValues = values ? Object.keys(values).filter(key => key !== "_hid").length > 0 : false;
    const seedsDefaults = applySchemaDefaults && !hasValues;
    const schemaDefaults = useMemo(() => defaultValuesFromSchema(schema), [schema]);
    const { resolved: resolvedDefaults, unresolved: unresolvedDefaults } = useDataContextResolver(seedsDefaults ? schemaDefaults : undefined);

    const initialValues = useMemo(() => {
        if (hasValues && values) return values;
        // An existing record with an empty value map: no defaults, the empty
        // map is the truth (a cleared value must not come back as its default).
        if (!applySchemaDefaults) return values ?? ({ _hid: "" } as IValues);
        // An expression default that nothing could resolve is no default — never
        // hand the form a phantom entry (see pruneUnresolvedDefaults), nor a
        // pill's "Could not resolve …" placeholder. The schema exempts
        // store-mode fields, whose raw template IS the value.
        return pruneUnresolvedDefaults(withoutUnresolved(resolvedDefaults, unresolvedDefaults) ?? schemaDefaults, schema);
    }, [values, hasValues, applySchemaDefaults, schemaDefaults, resolvedDefaults, unresolvedDefaults, schema])

    // Presentation mode for layout visibility (`ctx_presentation`): an edit form
    // publishes `edit`, a create form `create`; a search form is not a record
    // host and publishes nothing, nor does a form with `publishContext: false`
    // (it never touches the key, so it cannot clear an enclosing host's value).
    // Publish and clear are SEPARATE effects (see HostContextPublisher): a mode
    // switch overwrites in place; only ceasing to publish or unmounting clears.
    const formMode = configuration?.mode ?? FormValidationModes.create;
    const presentationMode: PresentationMode | undefined = !publishContext
        ? undefined
        : formMode === FormValidationModes.edit
            ? "edit"
            : formMode === FormValidationModes.create ? "create" : undefined;
    const publishesPresentation = presentationMode !== undefined;
    const { setContext: setPresentation, clear: clearPresentation } = usePublishContext(presentation);
    useEffect(() => {
        if (!presentationMode) return;
        setPresentation(presentationValues(presentationMode), PRESENTATION_SCHEMA);
    }, [presentationMode, setPresentation]);
    useEffect(() => {
        if (!publishesPresentation) return;
        return clearPresentation;
    }, [publishesPresentation, clearPresentation]);

    useEffect(() => {
        if (!publishContext) return;
        setContext(initialValues, schema);
        // Clear on unmount / when initialValues change so a stale snapshot from a
        // previous form (e.g. previous tab navigation entry) doesn't bleed into
        // consumers like TabLabelResolver.
        return () => clearContext();
    }, [initialValues, publishContext]);

    return <FormProvider
        name={name}
        _hid={hid}
        layouts={layouts}
        schema={schema}
        values={initialValues}
        user={user}
        collaborationId={collaborationId}
        formConfiguration={{
            ...configuration,
            ...(allowDataInput !== undefined ? { allowDataInput } : {}),
            ...(dataInputScope !== undefined ? { dataInputScope } : {}),
        }}
        resetSignal={resetSignal}
    >
        <SharedDocumentVersionProvider>
            <FormComputeBarrierProvider>
                <HostContextPublisher contextSchema={formConfig?.contextSchema} />
                <FormWindowCloseHandler ref={closeRef} armed={!!collaborationId || !!closeRef} actionRef={ownActionRef} />
                {collaborationId && <FormCollaborationEditorsWrapper>
                    <FormCollaborationEditors collaborationId={collaborationId}  formId={hid} />
                </FormCollaborationEditorsWrapper>}
                {/* A form of its own — say, a record edited from a read-only field's widget — does not
                    inherit that field's lock (FieldReadOnlyContext): the lock is per form. */}
                <FieldReadOnlyContext.Provider value={false}>
                    <AppliesOnChangeContext.Provider value={appliesOnChange}>
                        {/* Host boundary: the form's own presentation defaults; nothing of an enclosing
                            host or field (e.g. a left label row around this form) leaks in. */}
                        <FieldPresentationBoundary labelPlacement={hostPresentation?.labelPlacement ?? formConfig?.defaultLabelPlacement}>
                            <FieldsLayer schema={schema} overrides={overrides} fieldWrapper={fieldWrapper} />
                        </FieldPresentationBoundary>
                    </AppliesOnChangeContext.Provider>
                </FieldReadOnlyContext.Provider>
                <FormAction ref={mergedActionRef} onSubmit={onSubmit} onChange={onChange} onErrors={onErrors} contextKey={contextKey} showSaveButton={actionRef ? false : showSaveButton} />
            </FormComputeBarrierProvider>
        </SharedDocumentVersionProvider>
    </FormProvider>
}