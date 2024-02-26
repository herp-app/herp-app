import { forwardRef, useRef  } from "react";
import { FormValidationModes, IEntity, IFormResponse } from "../../../../forms/IForm";
import { useNotificationDispatch } from "../../../../notifications/NotificationContext";
import axios from "axios";
import Config from "../../../../../Config";
import { Button, DialogActions, DialogContent, Grid, Skeleton } from "@mui/material";
import Form from "../../../../forms/Form";
import { FieldPath } from "../../../../menus/IMenu";
import { FormActionRef } from "../../../../forms/FormAction";
import T from "../../../../translation/Translation";
import useConfiguration from "../../../../../utils/useConfiguration";
import { getBundleName, getHid } from "../../../../../utils/helper";
import useContentById from "../../../../../utils/useContentById";
import { FormCloseRef } from "../../../../forms/formHelper/FormWindowCloseHandler";

type Props = {
    formId: string;
    handleClose: () => void;
    onChange: (value: string) => void;
    contentId?: string;
}


const ReferenceSelectionForm = forwardRef((props: Props, ref: React.Ref<FormCloseRef>) => {
    const { formId , handleClose, onChange, contentId} = props;
    const notify = useNotificationDispatch();
    const actionRef = useRef<FormActionRef>(null);
    const {data: configuration} = useConfiguration<IFormResponse>('/forms/' + formId);
    const {data: entity} = useConfiguration<IEntity>(configuration ? '/entities/' + getHid(configuration.entity) : undefined);
    const {data: loadedValues} = useContentById(contentId);

    const collaborationId = !configuration ? undefined
        : contentId ? configuration._hid + "__" + contentId
        : configuration._hid + "__" + Math.round(new Date().getTime()/1000);



    return <>

        {/* LOADING FORM SCREEN */}
        {(!configuration || !entity || !((contentId && loadedValues) || contentId === undefined)) && <Grid container spacing={3}>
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
                        closeRef={ref}
                        values={loadedValues}
                        onSubmit={async (values, dispatch) => {
                            let valuesToSend: any = {
                                ...values,
                            }
                            delete valuesToSend._hid;

                            try {
                                 // Create Content
                                 if (!contentId) {
                                    const result = await axios.post(`${Config.backend_uri}/content/${getBundleName(configuration.entity.bundle)}/${configuration.entity.name}`, valuesToSend);
                                    if (result.data._hid) {
                                        onChange(result.data._hid);
                                    }
                                    notify({type: "NEW", notification: {
                                        title: entity.label,
                                        message: `Saved a new entry`,
                                    }})
                                }

                                // update content
                                if (contentId) {
                                    const result = await axios.put(`${Config.backend_uri}/content/${getBundleName(configuration.entity.bundle)}/${configuration.entity.name}/${contentId}`, valuesToSend);
                                    if (result.data._hid) {
                                        onChange(result.data._hid);
                                    }
                                    notify({type: "NEW", notification: {
                                        title: entity.label,
                                        message: `Updated data`,
                                    }})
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

                                notify({type: "NEW", notification: {
                                    severity: "error",
                                    title: `Could not save ${entity.label}`,
                                    message: e.message,
                                }})

                                throw e;
                            }

                        }}
                        collaborationId={collaborationId}
                        configuration={{mode: contentId && loadedValues ? FormValidationModes.edit : FormValidationModes.create}}
                    />
            </DialogContent>
            <DialogActions>
                <Button onClick={handleClose}><T>Cancel</T></Button>
                <Button onClick={() => { if (actionRef.current)  actionRef.current.saved()}}>
                    {contentId && <T>Update</T>}
                    {!contentId && <T>Create</T>}
                </Button>
            </DialogActions>
            </>}

    </>
});

export default ReferenceSelectionForm;