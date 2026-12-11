import type { FieldPath, IForm, ISchema, IValues } from "herp-types";
import type { FormActionRef } from "../../components/forms/FormAction";
import Axios from "axios";
import { useEffect, useMemo, useState } from "react";
import Form from "../../components/forms/Form";
import { FormValidationModes } from "herp-types";
import Config from "../../Config";
import { useSystemLogMessage } from "../../components/systemLogMessages/SystemLogMessagesContext";
import { randomId } from "../../components/systemLogMessages/utils";
import SectionHeader from "../../ui/section/SectionHeader";
import Section from "../../ui/section/Section";
import SectionContent from "../../ui/section/SectionContent";
import { useRef } from "react";
import { Alert, AlertTitle, Button, Icon, Tooltip } from "herp-ui";
import { useT } from "../../components/translation/Translation";
import { useDataContextById, useOwnDataContextById, useDataContextSet } from "../../app/dataContext/DataContext";
import useDataContextResolver from "../../app/dataContext/useDataContextResolver";
import SectionHeaderActions from "../../ui/section/SectionHeaderActions";
import { HeaderActionButton } from "../../components/menus/HeaderActions";
import { useSearchParams } from "react-router-dom";
import useTabNavigate from "../../app/tabs/useTabNavigate";
import useConfiguration from "../../utils/useConfiguration";
import useContentById, { isNotFoundError } from "../../utils/useContentById";
import { getSchemaValidation } from "../../components/forms/SchemaValidator";
import { getHid } from "../../utils/helper";
import useBundleDirectory from "../../utils/useBundleDirectory";
import { contentPathOf } from "../../utils/bundleDirectory";
import LoadingConfiguration from "../../ui/loadingIndicators/LoadingConfiguration";
import useSystemEvents from "../../utils/socket/useSystemEvents";
import { getEntityFormOverrides } from "./entityFormOverrides";
import { useRevealOnce } from "../../components/forms/SensitiveValueRevealDialog";
import { recordCapabilities, useReadOnlyFields } from "../../components/forms/readOnlyFields";
import { PageAreaTargetProvider, usePageHostTargets } from "../../ui/section/PageAreaTargetContext";
import { useEmbeddedSection } from "../../ui/section/EmbeddedSection";
import { refetchSettled } from "../../utils/refetchSettled";
import { createSaveEchoGuard, type SaveEchoGuard } from "./saveEcho";
import outer from "../../ui/spacing/outerSpacing.module.css";

/**
 * @file The form page of a menu: create or edit a record with the form's layout, save, "Save &
 * Back", the form's own actions, prefill, out-of-sync reload and read-only states (a record the
 * user may not update in its current state is greyed out). Embedded in another page (a list +
 * detail pane) it leaves "Save & Back" out — back would leave that page. The reload after a save
 * waits for a fetch that really finished, also when a live refresh cancels it, so the form re-seeds
 * from the saved values. The first update event after a save is the form's own echo; a further one
 * is a write that followed the save (a workflow), taken over when nothing was typed since. A save goes to the bundle name of the entity (`contentPathOf`), so the
 * page shows the form once that name is known. The page header offers the layout's page areas
 * their targets (header media and meta), and the layout's sidebar rail sits right of the whole
 * page; all disabled together with the form when the record may not be updated. The save buttons
 * are herp-ui Buttons (busy while saving, focusable while disabled so the tooltip gives the reason);
 * the warnings are herp-ui Alerts. A host can pass `onSaved` to hear about a save that went through,
 * and `onCreated` to take the new record of a create itself (then the form does not switch to the
 * record and the tab is not promoted to its edit). `onCreatedUnreadable` tells a host about a create
 * whose record the user may not read. An empty contentId in the own scope means "no record": a host
 * that shows a create form inside a record page hides that record with it. A create form whose host
 * set none publishes `contentId` without a value itself, so an element of its layout filtered by the
 * record waits without a configuration warning, and an outer record stays out. The prefill is checked
 * field by field, so one refused value drops only itself.
 */

/** The answer of the api to a value the schema refuses. */
type ValidationErrorAnswer = { name: string; type: string; path: FieldPath; message: string; schemaName: string; errorText: string };

type Props = {
    form: {
        name: string;
        _hid: string;
        type: "form";
        bundle: string;
        label: string;
        description?: string;
        entity: string;
    }
    /** Called once a save went through, not after a failed one. The profile loads the user again with it. */
    onSaved?: () => void;
    /** Called with the hid of the new record after a create went through. A host that shows the
     *  form in its own place (the rail of a calendar) uses it. The form then does not switch to the
     *  new record, and the tab is not promoted to its edit. */
    onCreated?: (hid: string) => void;
    /** Called after a create went through when the answer holds no record the user may read (the
     *  role may create but not read). There is no hid then, so onCreated is not called. The form
     *  starts again with its start values. */
    onCreatedUnreadable?: () => void;
}

const FormSection= (props: Props) => {
    // when no contentId is given then look if a contentId is in context.
    // OWN (tab) scope only — a contentId published at the root or in another
    // pane's scope must not turn this form into an edit of that record
    // (classic symptom: a half-filled create form suddenly adopts the values
    // of a record opened elsewhere).
    // An empty contentId is "no record" too. A host that shows a create form inside a record page
    // (the create rail of a calendar) sets it, so the layout elements of the form do not find
    // the record of that page.
    const action = useDataContextById("action");
    const contentId = useOwnDataContextById<{_hid: string; contentId: string}>("contentId")?.contentId || undefined;
    const mode: "create" | "edit" = action && action.hasOwnProperty("edit") ? "edit" : "create";

    if (mode === "edit" && !contentId) {
        return <NoRecordNotice form={props.form} />;
    }

    return <FormSectionLoader {...props} contentId={contentId} />
}


/**
 * Shown when a form is opened in EDIT mode but no record (contentId) is in
 * context. The usual cause is a menu whose action is an `edit` arm (which needs
 * an existing record) where a `link` arm (create a new entry) was intended.
 */
const NoRecordNotice = ({ form }: { form: Props["form"] }) => {
    const t = useT();
    return <Section>
        <SectionHeader title={t(form.label)} />
        <SectionContent>
            <Alert severity="warning" variant="outlined">
                <AlertTitle>{t("No record to edit")}</AlertTitle>
                {t("This form opened in edit mode, but no record was selected. Open it from a record, or — if this menu should create a new entry — change its action from “edit” to “link” (create).")}
            </Alert>
        </SectionContent>
    </Section>;
}


/**
 * The prefill checked against the entity schema, field by field. A refused value (text in a
 * number field) drops only itself, so the other values stay, e.g. the time of the slot a calendar
 * create starts with. Keys the schema does not know are kept, as the whole check keeps them.
 */
function validPrefill(fields: ISchema, prefill: IValues): IValues {
    const validator = getSchemaValidation(fields, {mode: FormValidationModes.edit, forceOptional: true});
    const kept: IValues = { ...prefill };
    for (const key of Object.keys(prefill)) {
        if (key === "_hid" || !(key in validator.fields)) continue;
        try {
            validator.validateSyncAt(key, prefill);
        } catch (e) {
            console.log(`The prefill value of "${key}" is not valid`, e instanceof Error ? e.message : e);
            delete kept[key];
        }
    }
    try {
        return validator.validateSync(kept) as IValues;
    } catch (e) {
        console.log("The prefill data is not valid", e instanceof Error ? e.message : e);
        return {_hid: ""};
    }
}


const FormCollaborationEditorsWrapper = ({children}: {children: React.ReactNode}) => <SectionHeaderActions>{children}</SectionHeaderActions>


const FormSectionLoader = (props: Props & {contentId?: string}) => {
    const t = useT();
    const { form, contentId } = props;
    const { addMessage } = useSystemLogMessage();
    const {data: configuration} = useConfiguration<IForm>('/forms/' + form._hid);
    const actionRef = useRef<FormActionRef>(null);
    const {data: loadedValues, refetch: reloadValues, remove: removeValues, error: loadError } = useContentById(contentId ? contentId.toString() : undefined, undefined);
    const { nameOf } = useBundleDirectory();
    // Empty until the bundle name is known. The form shows only then, so a save never goes out
    // under the bundle hid.
    const contentPath = useMemo(() => contentPathOf(configuration?.entity, nameOf), [configuration?.entity, nameOf]);

    const [, setContentId] = useDataContextSet<{contentId?: string}>("contentId");
    // A create form has no record. Its own scope then publishes `contentId` without a value, unless
    // the host set one (the create rail of a calendar). An element filtered by the record (a view
    // placed in the form) waits, and that wait is no configuration mistake (useContextRequestGate).
    // The `contentId` of an outer scope (the root follows the focused tab of a split) stays out.
    const ownHasContentId = useOwnDataContextById("contentId") !== undefined;
    useEffect(() => {
        if (contentId || ownHasContentId) return;
        setContentId({});
    }, [contentId, ownHasContentId, setContentId]);
    const [saving, setSaving] = useState(false);
    const [resetSignal, setResetSignal] = useState(0);
    const [isOutOfSync, setIsOutOfSync] = useState(false);
    // Tells the echo of this form's own save from a write that followed it (see saveEcho.ts).
    const saveEchoRef = useRef<SaveEchoGuard | null>(null);
    if (!saveEchoRef.current) saveEchoRef.current = createSaveEchoGuard();
    const saveEcho = saveEchoRef.current;
    // The reload the form starts after its own save. A write that follows the save waits for it.
    const ownReloadRef = useRef<Promise<void> | null>(null);
    // Set while a "Save & Back" is in flight: its create-branch must NOT
    // promote the tab to edit (that would push the create form into the tab's
    // backHistory, so the following back would return to the empty create
    // instead of the screen the user came from).
    const saveBackInFlightRef = useRef(false);
    // Values a create response reveals once (a generated api-key secret),
    // shown until the user closes the dialog.
    const { reveal, revealDialog } = useRevealOnce();
    const { backOne, promoteToEdit } = useTabNavigate();
    const embedded = useEmbeddedSection();
    let [searchParams] = useSearchParams();

    // Refetch server values and re-seed the form atoms (discards local edits).
    // refetchSettled waits for a fetch that really finished. The live refresh of the
    // content:update event of a save can cancel our fetch, and then a plain refetch
    // comes back with the old values.
    const triggerReload = async () => {
        const reloaded = await refetchSettled(reloadValues);
        // Still fetching means every fetch we joined was cancelled again, so the data is still
        // the old one. Then the form keeps the values it has now. After a save these are the
        // values that were just sent.
        if (reloaded.isFetching) {
            return;
        }
        setResetSignal(s => s + 1);
        setIsOutOfSync(false);
    };

    // Prefilling form values: from the url `?prefill=` param AND from the
    // `prefill` data context set by a menu `link` action (already resolved
    // against the source context, e.g. the timeline's current record). Both are
    // validated against the entity schema, field by field (see validPrefill).
    const contextPrefill = useDataContextById<IValues>("prefill");
    let prefilledValues: IValues = useMemo(() => {
        if (contentId || !configuration) return { _hid: "" };
        const urlPrefill = searchParams.get("prefill");
        const merged: IValues = {
            ...(urlPrefill ? JSON.parse(urlPrefill) : {}),
            ...(contextPrefill ?? {}),
        };
        if (Object.keys(merged).filter((k) => k !== "_hid").length === 0) return { _hid: "" };
        return validPrefill(configuration.entity.fields as ISchema, merged);
    }, [searchParams, contextPrefill, configuration, contentId])


    // Show a reload prompt when the server signals an external update on this contentId.
    // The first update after a save of this form is its own echo, so the sender doesn't see it twice.
    useSystemEvents(["content"], ["update"], (updateEvent) => {
        if (!updateEvent || updateEvent.payload?.content !== contentId) return;
        const echo = saveEcho.take();
        if (echo === "own") return;
        if (echo === "followUp") {
            // A write that followed the save: a workflow the save started (a calculation, a price)
            // wrote the record. The form takes it over once its own reload is through and nothing was
            // typed since. While the user types on it stays quiet, as it does about its own echo.
            void (ownReloadRef.current ?? Promise.resolve()).then(() => {
                if (actionRef.current && !actionRef.current.hasUserEdits()) return triggerReload();
                return undefined;
            });
            return;
        }

        // Nothing typed here, nothing to lose: take the new data over silently. A workflow started
        // from this form (an offer, a price run) writes the record it was opened on — prompting
        // then would be a warning about changes nobody made.
        if (actionRef.current && !actionRef.current.hasUserEdits()) {
            void triggerReload();
            return;
        }

        setIsOutOfSync(true);
        addMessage({
            id: randomId(),
            title: t("Form was updated"),
            message: t("Another user saved this form. Click reload to load the new data. Your local changes will be lost."),
            category: "data",
            variant: "warning",
            readableOnUi: true,
            source: "client",
            timestamp: new Date().toISOString(),
            requireAck: true,
            actions: [{
                label: t("Reload"),
                onClick: (_id, close) => { triggerReload(); close(); },
            }],
        });
    });

    const collaborationId = !configuration ? undefined
        : contentId ? configuration._hid + "__" + contentId
        : configuration._hid + "__" + Math.round(new Date().getTime()/1000);

    // Optional header-title override resolved against the live `formValues`
    // context (published by the Form). Falls back to the label when empty.
    const { resolved: resolvedHeader } = useDataContextResolver(
        configuration?.headerTitle ? ({ title: configuration.headerTitle } as unknown as IValues) : undefined,
    );
    const headerTitle = (typeof resolvedHeader?.title === "string" && resolvedHeader.title.length > 0)
        ? resolvedHeader.title
        : t(form.label);

    // A loaded record may forbid update in its CURRENT state — the server sends
    // per-record `_can` (incl. filter-based denies, e.g. "no edit once done").
    // Grey out the save + disable the fields instead of only failing on submit.
    const updateForbidden = !!contentId
        && recordCapabilities(loadedValues)?.update === false;
    const readonlyReason = t("You don't have permission to update this record in its current state.");
    // Targets of the layout's page areas; a portalled page area is disabled with the form.
    const pageHost = usePageHostTargets({ disabled: updateForbidden });
    const { targets: pageTargets, headerMedia, headerMeta, sidebarRail } = pageHost;

    // A record the user may update can still hold fields they may only read (`_can.readOnlyFields`:
    // a role's field-level update deny, or the profile fields only on their own user record).
    // The form renders them read-only rather than dropping the change silently on save.
    const { schema: formSchema, fieldWrapper: readOnlyFieldWrapper } = useReadOnlyFields(
        configuration?.entity.fields as ISchema | undefined,
        contentId ? loadedValues : undefined,
    );

    // Built-in save buttons. They are standard actions but participate in the
    // sortable header-action layout, so they are rendered as named tokens.
    const saveButton = (
        <Tooltip key="save" title={updateForbidden ? readonlyReason : ""}>
        <Button
            startIcon={<Icon name="save" size="md" />}
            disabled={isOutOfSync || updateForbidden}
            focusableWhenDisabled
            onClick={() => {
                if (actionRef.current) {
                    setSaving(true);
                    actionRef.current.saved(() => {
                        setSaving(false);
                    });
                }
            }}
            loading={saving}
        >
            {isOutOfSync ? t("Reload required") : t("Save")}
        </Button>
        </Tooltip>
    );
    const saveBackButton = (
        <Tooltip key="saveBack" title={updateForbidden ? readonlyReason : ""}>
        <Button
            startIcon={<Icon name="save" size="md" />}
            endIcon={<Icon name="arrow_back" size="md" />}
            disabled={isOutOfSync || updateForbidden}
            focusableWhenDisabled
            onClick={() => {
                if (actionRef.current) {
                    setSaving(true);
                    saveBackInFlightRef.current = true;
                    actionRef.current.saved((success) => {
                        setSaving(false);
                        saveBackInFlightRef.current = false;
                        // Only navigate after a successful save; validation
                        // failure keeps the user on the form so they can fix
                        // the offending field.
                        if (success) backOne();
                    });
                }
            }}
            loading={saving}
        >
            {t("Save & Back")}
        </Button>
        </Tooltip>
    );

    // Resolve the render order. An explicit `actionLayout` controls order and
    // built-in visibility (a missing "save"/"saveBack" token hides it). Without
    // one, the default is save, saveBack, then the custom actions. Custom
    // actions absent from an explicit layout (e.g. just added) are appended.
    const customHids = (configuration?.actions ?? []).map((a) => getHid(a._hid));
    const baseLayout = (configuration?.actionLayout && configuration.actionLayout.length > 0)
        ? configuration.actionLayout
        : ["save", "saveBack", ...customHids];
    // Embedded, "Save & Back" becomes "Save" (back would leave the host page) — once, so a layout
    // with both keeps one save button, and one with only "Save & Back" keeps a way to save.
    const finalLayout = [...baseLayout, ...customHids.filter((h) => !baseLayout.includes(h))]
        .map((token) => (embedded && token === "saveBack" ? "save" : token))
        .filter((token, index, all) => token !== "save" || all.indexOf("save") === index);

    const headerActionNodes = finalLayout.map((token) => {
        if (token === "save") return saveButton;
        if (token === "saveBack") return saveBackButton;
        const menu = (configuration?.actions ?? []).find((a) => getHid(a._hid) === token);
        if (!menu) return null;
        return <HeaderActionButton key={token} action={menu} contentId={contentId} />;
    });

    return (
        <Section rail={sidebarRail}>
            <SectionHeader
                title={headerTitle}
                actions={<>{headerActionNodes}</>}
                avatar={headerMedia}
                meta={headerMeta}
            />
           <SectionContent>

            {/* RECORD MISSING / NOT LOADABLE */}
            {loadError && <Alert severity="warning" variant="outlined">
                {t(isNotFoundError(loadError) ? "The record no longer exists." : "The record could not be loaded.")}
            </Alert>}

            {/* LOADING FORM SCREEN */}
            {!loadError && (!configuration || !contentPath || !((contentId && loadedValues) || contentId === undefined)) && <LoadingConfiguration />}

            {/* DISPLAY FORM */}
            {configuration && contentPath && ((contentId && loadedValues) || contentId === undefined) && <PageAreaTargetProvider value={pageTargets}><div>
                    {updateForbidden && (
                        <Alert severity="info" className={outer.mb2}>{readonlyReason}</Alert>
                    )}
                    {/* A native disabled fieldset switches off every form control
                        inside it, so the whole form goes read-only without touching
                        each widget. */}
                    <fieldset disabled={updateForbidden} style={{ border: "none", margin: 0, padding: 0, minInlineSize: 0 }}>
                    <Form
                        hid={configuration._hid}
                        name={configuration.name}
                        schema={formSchema ?? configuration.entity.fields}
                        fieldWrapper={readOnlyFieldWrapper}
                        layouts={configuration.layouts}
                        overrides={getEntityFormOverrides(getHid(configuration.entity._hid))}
                        actionRef={actionRef}
                        values={{...prefilledValues, ...loadedValues}}
                        onSubmit={async (values, dispatch) => {
                            const valuesToSend: Partial<IValues> = {
                                ...values,
                            };
                            delete valuesToSend._hid;
                            try {
                                // Create Content
                                if (!contentId) {
                                   const result = await Axios.post<IValues>(`${Config.backend_uri}/${contentPath}`, valuesToSend);
                                    addMessage({
                                        id: randomId(),
                                        title: t(configuration.entity.label),
                                        message: t("Saved a new entry"),
                                        category: "data",
                                        variant: "success",
                                        readableOnUi: true,
                                        source: "client",
                                        timestamp: new Date().toISOString(),
                                    });
                                    // Empty when the role may create but not read: the server
                                    // returns only what the user may see, so there is no
                                    // record to switch to.
                                    const newHid = getHid(result.data);
                                    // A host with its own place for the form takes the new record
                                    // itself. The form does not switch to it then, else it would
                                    // load the record for a moment before the host closes it.
                                    if (newHid && !props.onCreated) {
                                        setContentId({contentId: newHid});
                                    }
                                    // The response may carry values the server reveals this one
                                    // time only (a generated api-key secret). Show them before
                                    // anything navigates away — promoting the tab or "Save & Back"
                                    // would unmount this section — and continue once they are closed.
                                    await reveal(result.data, configuration.entity.fields as ISchema, configuration.entity.label || form.label);
                                    // Promote this "create" tab to the edit of the
                                    // just-saved record: rewrites the tab entry to
                                    // the entity's edit menu + new hid, so the URL
                                    // gains the hid, the tab label resolves from the
                                    // record and browser-Back returns to the create.
                                    // Skipped for "Save & Back": that flow leaves
                                    // the screen entirely, so promoting (and its
                                    // backHistory snapshot) would only get in the way.
                                    // Without a readable record the create form stays,
                                    // emptied for the next entry instead of offering
                                    // the saved values for a second, duplicate create.
                                    // A host with its own place for the form takes the new record
                                    // itself. Then the tab stays as it is.
                                    if (props.onCreated) {
                                        if (newHid) {
                                            props.onCreated(newHid);
                                        } else {
                                            setResetSignal(s => s + 1);
                                        }
                                    } else if (!saveBackInFlightRef.current) {
                                        if (newHid) {
                                            promoteToEdit(String(form._hid), newHid);
                                        } else {
                                            setResetSignal(s => s + 1);
                                        }
                                    }
                                    if (!newHid) {
                                        props.onCreatedUnreadable?.();
                                    }
                                }

                                // update content
                                if (contentId) {
                                    // The resulting content:update socket event is this form's own echo.
                                    // Said BEFORE the PUT so the event arrives within the window.
                                    saveEcho.saved();

                                    await Axios.put(`${Config.backend_uri}/${contentPath}/${contentId}`, valuesToSend);

                                    addMessage({
                                        id: randomId(),
                                        title: t(configuration.entity.label),
                                        message: t("Saved"),
                                        category: "data",
                                        variant: "success",
                                        readableOnUi: true,
                                        source: "client",
                                        timestamp: new Date().toISOString(),
                                    });
                                    // The save was the user's own action — reload is the immediate consequence.
                                    const ownReload = triggerReload();
                                    ownReloadRef.current = ownReload;
                                    await ownReload;
                                }
                            } catch (e) {
                                const answer = (e as { response?: { data?: Partial<ValidationErrorAnswer> } }).response?.data;
                                if (answer?.name === "ValidationError") {
                                    const validationError = answer as ValidationErrorAnswer;
                                    dispatch({
                                        type: "SHOW_ERROR", 
                                        fieldPath: validationError.path,
                                    });
                                    dispatch({
                                        type: "SET_ERROR", 
                                        fieldPath: validationError.path,
                                        error: validationError.errorText,
                                    });
                                    throw e;
                                }

                                throw e;
                            }
                            // Only reached when the save went through, a failed save throws above.
                            props.onSaved?.();
                        }}
                        collaborationId={collaborationId}
                        formCollaborationEditorsWrapper={FormCollaborationEditorsWrapper}
                        contextKey={"formValues"}
                        configuration={{mode: contentId && loadedValues ? FormValidationModes.edit : FormValidationModes.create}}
                        resetSignal={resetSignal}
                    />
                    </fieldset>
            </div></PageAreaTargetProvider>}
            </SectionContent>
            {revealDialog}
        </Section>
    );

}

export default FormSection;