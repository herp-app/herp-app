import type { FormActionRef } from "../../../../forms/FormAction";
import { Alert } from "herp-ui";
import type { FormCloseRef } from "../../../../forms/formHelper/FormWindowCloseHandler";
import type { FieldPath, IEntity, IForm, IValues } from "herp-types";
import { FormValidationModes } from "herp-types";
import { forwardRef, useMemo, useRef } from "react";
import axios from "axios";
import Config from "../../../../../Config";
import { DialogContent, Grid, Skeleton } from "@mui/material";
import Form from "../../../../forms/Form";
import { useT } from "../../../../translation/Translation";
import useConfiguration from "../../../../../utils/useConfiguration";
import useBundleDirectory from "../../../../../utils/useBundleDirectory";
import { contentPathOf } from "../../../../../utils/bundleDirectory";
import useContentById, { isNotFoundError } from "../../../../../utils/useContentById";
import { useSystemLogMessage } from "../../../../systemLogMessages/SystemLogMessagesContext";
import { randomId } from "../../../../systemLogMessages/utils";
import { useRevealOnce } from "../../../../forms/SensitiveValueRevealDialog";

/**
 * @file Create and edit tab of the reference modal, and the small form below a reference field
 * (`inline`, without the window's padding and dividers): the configured form, saved under the bundle
 * name of its entity (`contentPathOf`). The form shows once that name is known, so a save never goes
 * out under the bundle hid.
 */

/** The answer of the api to a value the schema refuses. */
type ValidationErrorAnswer = { name: string; type: string; path: FieldPath; message: string; schemaName: string; errorText: string };

type Props = {
    formId: string;
    onChange: (value: string) => void;
    contentId?: string;
    /** Submit trigger for the modal's top-right Apply button — the form's own
     *  save button is hidden here so the action isn't offered twice. */
    actionRef?: React.RefObject<FormActionRef>;
    /** Below the field, not in a window: no window padding and dividers, a shorter placeholder. */
    inline?: boolean;
}


/** The form's frame in a window: its padding, with dividers around the form (`plain`: none). */
function WindowFrame({ children, plain = false }: { children: React.ReactNode; plain?: boolean }) {
    return <DialogContent dividers={!plain}>{children}</DialogContent>;
}

/** The form's frame below a field: none, the panel around it has its own spacing. */
function InlineFrame({ children }: { children: React.ReactNode; plain?: boolean }) {
    return <>{children}</>;
}

const ReferenceSelectionForm = forwardRef((props: Props, ref: React.Ref<FormCloseRef>) => {
    const { formId, onChange, contentId, inline = false } = props;
    // In a window the form has the window's padding and dividers; below a field the panel has its own.
    const Frame = inline ? InlineFrame : WindowFrame;
    const { addMessage } = useSystemLogMessage();
    const t = useT();
    const localActionRef = useRef<FormActionRef>(null);
    const actionRef = props.actionRef ?? localActionRef;
    const {data: configuration} = useConfiguration<IForm>('/forms/' + formId);
    // The form's own populated entity, as the standalone form page uses it: its fields carry the
    // widgets down to the deepest document (a block's layout, say). The entity endpoint populates
    // only a few levels, so deep widgets arrive as hid strings and render as the plain default.
    const entity: IEntity | undefined = configuration && typeof configuration.entity === "object" ? configuration.entity : undefined;
    const {data: loadedValues, error: loadError} = useContentById(contentId);
    const { nameOf } = useBundleDirectory();
    // Empty until the bundle name is known. The form shows only then.
    const contentPath = useMemo(() => contentPathOf(configuration?.entity, nameOf), [configuration?.entity, nameOf]);
    const { reveal, revealDialog } = useRevealOnce();

    const collaborationId = !configuration ? undefined
        : contentId ? configuration._hid + "__" + contentId
        : configuration._hid + "__" + Math.round(new Date().getTime()/1000);



    return <>

        {/* RECORD MISSING / NOT LOADABLE */}
        {loadError && <Frame plain><Alert severity="warning" variant="outlined">
            {t(isNotFoundError(loadError) ? "The record no longer exists." : "The record could not be loaded.")}
        </Alert></Frame>}

        {/* LOADING FORM SCREEN */}
        {!loadError && (!configuration || !entity || !contentPath || !((contentId && loadedValues) || contentId === undefined)) && <Grid container spacing={3}>
            {Array.from(Array(inline ? 4 : 10).keys()).map(item => <Grid key={item} item xs={6}>
                <Skeleton variant="rectangular" width="100%" height={50} />
            </Grid>
            )}
        </Grid>}


        {/* DISPLAY FORM */}
        {configuration && entity && contentPath && ((contentId && loadedValues) || contentId === undefined) && <>
        
            <Frame>
                    <Form
                        hid={configuration._hid}
                        name={configuration.name}
                        schema={entity.fields}
                        layouts={configuration.layouts}
                        actionRef={actionRef}
                        closeRef={ref}
                        values={loadedValues}
                        // Publish the modal form's LIVE values under its own
                        // scope (the modal's DataContextProvider), so pills
                        // like {{context(formValues:/product)}} on its fields
                        // resolve against THIS form and update while typing.
                        contextKey="formValues"
                        onSubmit={async (values, dispatch) => {
                            const valuesToSend: Partial<IValues> = {
                                ...values,
                            };
                            delete valuesToSend._hid;

                            try {
                                 // Create Content
                                 if (!contentId) {
                                    const result = await axios.post(`${Config.backend_uri}/${contentPath}`, valuesToSend);
                                    // Show values the server reveals this one time (a generated api-key secret) before
                                    // selecting the new record ends this create tab.
                                    await reveal(result.data, entity.fields, entity.label);
                                    if (result.data._hid) {
                                        onChange(result.data._hid);
                                    }
                                    addMessage({
                                        id: randomId(),
                                        title: t(entity.label),
                                        message: t("Saved a new entry"),
                                        category: "data",
                                        variant: "success",
                                        readableOnUi: true,
                                        source: "client",
                                        timestamp: new Date().toISOString(),
                                    });
                                }

                                // update content
                                if (contentId) {
                                    const result = await axios.put(`${Config.backend_uri}/${contentPath}/${contentId}`, valuesToSend);
                                    if (result.data._hid) {
                                        onChange(result.data._hid);
                                    }
                                    addMessage({
                                        id: randomId(),
                                        title: t(entity.label),
                                        message: t("Updated data"),
                                        category: "data",
                                        variant: "success",
                                        readableOnUi: true,
                                        source: "client",
                                        timestamp: new Date().toISOString(),
                                    });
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

                        }}
                        collaborationId={collaborationId}
                        configuration={{mode: contentId && loadedValues ? FormValidationModes.edit : FormValidationModes.create}}
                        showSaveButton={false}
                    />
            </Frame>
            </>}

        {revealDialog}
    </>
});

export default ReferenceSelectionForm;