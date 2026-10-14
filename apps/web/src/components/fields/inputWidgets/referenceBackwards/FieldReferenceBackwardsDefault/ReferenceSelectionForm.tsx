import type { FormActionRef } from "../../../../forms/FormAction";
import type { FieldPath, IEntity, IForm, IValues } from "herp-types";
import { FormValidationModes } from "herp-types";
import { useRef  } from "react";
import axios from "axios";
import Config from "../../../../../Config";
import { Alert, DialogContent, Grid, Skeleton } from "@mui/material";
import Form from "../../../../forms/Form";
import { useT } from "../../../../translation/Translation";
import useConfiguration from "../../../../../utils/useConfiguration";
import { getBundleName } from "../../../../../utils/helper";
import useContentById, { isNotFoundError } from "../../../../../utils/useContentById";
import { useSystemLogMessage } from "../../../../systemLogMessages/SystemLogMessagesContext";
import { randomId } from "../../../../systemLogMessages/utils";
import { useRevealOnce } from "../../../../forms/SensitiveValueRevealDialog";

type Props = {
    formId: string;
    onChange: (value: string) => void;
    contentId?: string;
    /** Initial values for create mode (ignored in edit mode) — e.g. the seeded
     *  backwards reference and resolved `createDefaults`. */
    seedValues?: IValues;
    /** Submit trigger for the modal's top-right Apply button — the form's own
     *  save button is hidden here so the action isn't offered twice. */
    actionRef?: React.RefObject<FormActionRef>;
}

export default function ReferenceSelectionForm (props: Props) {
    const { formId, onChange, contentId, seedValues} = props;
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
    const { reveal, revealDialog } = useRevealOnce();

    const collaborationId = !configuration ? undefined
        : contentId ? configuration._hid + "__" + contentId
        : configuration._hid + "__" + Math.round(new Date().getTime()/1000);

    return <>

        {/* RECORD MISSING / NOT LOADABLE */}
        {loadError && <DialogContent><Alert severity="warning" variant="outlined">
            {t(isNotFoundError(loadError) ? "The record no longer exists." : "The record could not be loaded.")}
        </Alert></DialogContent>}

        {/* LOADING FORM SCREEN */}
        {!loadError && (!configuration || !entity || !((contentId && loadedValues) || contentId === undefined)) && <Grid container spacing={3}>
            {Array.from(Array(10).keys()).map(item => <Grid key={item} item xs={6}>
                <Skeleton variant="rectangular" width="100%" height={50} />
            </Grid>
            )}
        </Grid>}


        {/* DISPLAY FORM */}
        {configuration && entity && ((contentId && loadedValues) || contentId === undefined)&& <>
        
            <DialogContent dividers={true}>
                    <Form
                        hid={configuration._hid}
                        name={configuration.name}
                        schema={entity.fields}
                        layouts={configuration.layouts}
                        actionRef={actionRef}
                        values={contentId ? loadedValues : seedValues}
                        // Publish the modal form's LIVE values under its own
                        // scope (the modal's DataContextProvider), so pills
                        // like {{context(formValues:/product)}} on its fields
                        // resolve against THIS form and update while typing.
                        contextKey="formValues"
                        onSubmit={async (values, dispatch) => {
                            let valuesToSend: any = {
                                ...values,
                            }
                            delete valuesToSend._hid;

                            try {
                                 // Create Content
                                 if (!contentId) {
                                    const result = await axios.post(`${Config.backend_uri}/content/${getBundleName(configuration.entity.bundle)}/${configuration.entity.name}`, valuesToSend);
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
                                    const result = await axios.put(`${Config.backend_uri}/content/${getBundleName(configuration.entity.bundle)}/${configuration.entity.name}/${contentId}`, valuesToSend);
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
                            } catch (e: any) {
                                if (e.response.data.name === "ValidationError") {
                                    const validationError: {name: string, type: string, path: FieldPath, message: string, schemaName: string, errorText: string} = e.response.data;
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
            </DialogContent>
            </>}

        {revealDialog}
    </>
}