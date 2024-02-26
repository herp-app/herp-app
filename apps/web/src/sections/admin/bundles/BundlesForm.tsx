import Section from "../../../ui/section/Section";
import SectionHeader from "../../../ui/section/SectionHeader";
import SectionContent from "../../../ui/section/SectionContent";
import { ISchema } from '../../../components/fields/ISchema';
import useConfiguration from "../../../utils/useConfiguration";
import Form from "../../../components/forms/Form";
import { IValues } from "../../../app/IApp";
import { useDataContextById } from "../../../app/dataContext/DataContext";
import { useRef, useState } from "react";
import { FormActionRef } from "../../../components/forms/FormAction";
import { LoadingButton } from "@mui/lab";
import SaveIcon from '@mui/icons-material/Save';
import { useNavigate } from "react-router-dom";
import { t } from "../../../components/translation/Translation";
import Axios from "axios";
import Config from "../../../Config";
import { useNotificationDispatch } from "../../../components/notifications/NotificationContext";
import { FieldPath } from "../../../components/menus/IMenu";
import LoadingConfiguration from "../../../ui/loadingIndicators/LoadingConfiguration";

type Props = {

}

const BundlesForm= (props: Props) => {
    const contentId = useDataContextById<{_hid: string; contentId: string}>("contentId")?.contentId;
    return <BundlesFormLoader {...props} contentId={contentId} />

}

const BundlesFormLoader= (props: Props & {contentId?: string}) => {
    const { contentId } = props;
    const {data: schemaLoaded, isLoading} = useConfiguration<{schema: ISchema, filterSchema: ISchema}>("/bundles/schema");
    const {data: values, remove: removeValues} = useConfiguration<IValues>(contentId ? `/bundles/${contentId}` : undefined);
    const actionRef = useRef<FormActionRef>(null);
    const [saving, setSaving] = useState(false);
    const navigate = useNavigate();
    const notify = useNotificationDispatch();


    if (!schemaLoaded || isLoading) {
        return <LoadingConfiguration />
    }

    let schema = schemaLoaded.schema;
    delete schema._hid;
    delete schema.type;

    return <Section>
        <SectionHeader
            title="Edit Bundle"
            subtitle="Edit the bundle"
            actions={
                <>
                    <LoadingButton
                        startIcon={<SaveIcon />}
                        onClick={() => { 
                            if (actionRef.current) { 
                                setSaving(true); 
                                actionRef.current.saved((success) => {
                                    if (success) {
                                        navigate(-1);
                                    } else {
                                        setSaving(false);
                                    }
                                });
                            }
                        }}
                        loading={saving}
                        loadingPosition="start"
                    >
                        {contentId ? t("Update") : t("Save")}
                    </LoadingButton>
                </>
            }
        />
        <SectionContent>
                {schema && ((contentId && values) || contentId === undefined) && <Form
                    hid={"Form.63be9dfb386cd6c650ae61c5"}
                    name="bundleForm"
                    schema={schema}
                    values={values}
                    actionRef={actionRef}
                    onSubmit={async (values, dispatch) => {
                        let valuesToSend: any = {
                            ...values,
                        }
                        delete valuesToSend._hid;

                        try {
                            // Create Content
                            if (!contentId) {
                                await Axios.post(`${Config.backend_uri}/bundles`, valuesToSend);
                                notify({type: "NEW", notification: {
                                    title: "Bundle",
                                    message: `Saved a new bundle`,
                                }})
                            }

                            // update content
                            if (contentId) {
                                await Axios.put(`${Config.backend_uri}/bundles/${contentId}`, valuesToSend);
                                notify({type: "NEW", notification: {
                                    title: "Bundle",
                                    message: `Updated data`,
                                }});
                                removeValues();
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
                                title: `Could not save Bundle`,
                                message: e.message,
                            }})

                            throw e;
                        }
                    }}
                />}
        </SectionContent>
        
    </Section>;

}

export default BundlesForm;
