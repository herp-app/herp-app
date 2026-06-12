import type { FieldPath, ISchema, IValues } from 'herp-types';
import type { FormActionRef } from "../../../components/forms/FormAction";
import Section from "../../../ui/section/Section";
import SectionHeader from "../../../ui/section/SectionHeader";
import SectionContent from "../../../ui/section/SectionContent";
import useConfiguration from "../../../utils/useConfiguration";
import Form from "../../../components/forms/Form";
import { useDataContextById } from "../../../app/dataContext/DataContext";
import { useRef, useState, type ComponentType } from "react";
import { LoadingButton } from "@mui/lab";
import SaveIcon from '@mui/icons-material/Save';
import { useNavigate } from "react-router-dom";
import { useT } from "../../../components/translation/Translation";
import Axios from "axios";
import Config from "../../../Config";
import { useSetAtom } from "jotai";
import { addNotificationAtom } from "../../../components/notifications/NotificationContext";
import type { IFormOverrides } from "../../../components/forms/FormInterfaces";
import FieldReferenceMenu from "../../../components/fields/inputWidgets/reference/FieldReferenceMenu";

/** Render the entity's `defaultMenu` reference with the menu-tree chooser
 *  instead of the generic reference autocomplete. */
const ENTITY_FORM_OVERRIDES: IFormOverrides = {
    // Cast: FieldReferenceMenu is typed for a string Menu-reference value, which
    // is narrower than the override registry's IFieldsInputWidgetProps<any>.
    componentByPath: [[/^defaultMenu$/, FieldReferenceMenu as unknown as ComponentType<any>]],
};

type Props = {

}

const EntityForm= (props: Props) => {
    const contentId = useDataContextById<{_hid: string; contentId: string}>("contentId")?.contentId;
    return <EntitiesFormLoader {...props} contentId={contentId} />

}

const EntitiesFormLoader= (props: Props & {contentId?: string}) => {
    const t = useT();
    const { contentId } = props;
    let {data: schema} = useConfiguration<{schema: ISchema, filterSchema: ISchema}>("/entities/schema");
    // remove fields from schema that will be filled from the backend and there is no need to do this in the frontend
    if (schema) {
        delete schema.schema.fields;
        delete schema.schema._hid;
        delete schema.schema.type;
    }
    const {data: values, remove: removeValues} = useConfiguration<IValues>(contentId ? `/entities/${contentId}` : undefined);
    const actionRef = useRef<FormActionRef>(null);
    const [saving, setSaving] = useState(false);
    const navigate = useNavigate();
    const notify = useSetAtom(addNotificationAtom);

    return <Section>
        <SectionHeader
            title="Edit Entity"
            subtitle="Edit the entity"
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
                    name="entityForm"
                    schema={schema.schema}
                    values={values}
                    actionRef={actionRef}
                    overrides={ENTITY_FORM_OVERRIDES}
                    onSubmit={async (values, dispatch) => {
                        let valuesToSend: any = {
                            ...values,
                        }
                        delete valuesToSend._hid;

                        try {
                            // Create Content
                            if (!contentId) {
                                await Axios.post(`${Config.backend_uri}/entities`, valuesToSend);
                                notify({
                                    title: "Entity",
                                    message: `Saved a new entity`,
                                })
                            }

                            // update content
                            if (contentId) {
                                await Axios.put(`${Config.backend_uri}/entities/${contentId}`, valuesToSend);
                                notify({
                                    title: "Entity",
                                    message: `Updated data`,
                                });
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

                            throw e;
                        }
                    }}
                />}
        </SectionContent>
        
    </Section>;

}

export default EntityForm;
