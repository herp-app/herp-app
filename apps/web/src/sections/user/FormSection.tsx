import Axios from "axios";
import { useMemo, useState } from "react";
import Form from "../../components/forms/Form";
import { FormValidationModes, IFormResponse } from "../../components/forms/IForm";
import Config from "../../Config";
import { useNotificationDispatch } from "../../components/notifications/NotificationContext";
import { FieldPath } from "../../components/menus/IMenu";
import SectionHeader from "../../ui/section/SectionHeader";
import Section from "../../ui/section/Section";
import SectionContent from "../../ui/section/SectionContent";
import { useRef } from "react";
import { FormActionRef } from "../../components/forms/FormAction";
import SaveIcon from '@mui/icons-material/Save';
import { t } from "../../components/translation/Translation";
import { useDataContextById, useDataContextSet } from "../../app/dataContext/DataContext";
import SectionHeaderActions from "../../ui/section/SectionHeaderActions";
import { useSearchParams } from "react-router-dom";
import useConfiguration from "../../utils/useConfiguration";
import useContentById from "../../utils/useContentById";
import LoadingButton from '@mui/lab/LoadingButton';
import { IValues } from "../../app/IApp";
import { getSchemaValidation } from "../../components/forms/SchemaValidator";
import { ISchema } from "../../components/fields/ISchema";
import { getBundleName } from "../../utils/helper";
import LoadingConfiguration from "../../ui/loadingIndicators/LoadingConfiguration";
import useSystemEvents from "../../utils/socket/useSystemEvents";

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
}

const FormSection= (props: Props) => {
    // when no contentId is given then look if a contentId is in context
    const action = useDataContextById("action");
    const contentId = useDataContextById<{_hid: string; contentId: string}>("contentId")?.contentId;
    const mode: "create" | "edit" = action && action.hasOwnProperty("edit") ? "edit" : "create";

    if (mode === "edit" && !contentId) {
        return <>Not loadable</>;
    }

    return <FormSectionLoader {...props} contentId={contentId} />
}


const FormCollaborationEditorsWrapper = ({children}: {children: React.ReactNode}) => <SectionHeaderActions>{children}</SectionHeaderActions>


const FormSectionLoader = (props: Props & {contentId?: string}) => {
    const { form, contentId } = props;
    const notify = useNotificationDispatch();
    const {data: configuration} = useConfiguration<IFormResponse>('/forms/' + form._hid);
    const actionRef = useRef<FormActionRef>(null);
    const {data: loadedValues, refetch: reloadValues, remove: removeValues } = useContentById(contentId ? contentId.toString() : undefined, undefined);

    const [, setContentId] = useDataContextSet<{contentId: string}>("contentId");
    const [saving, setSaving] = useState(false);
    let [searchParams] = useSearchParams();

    // Prefilling form values via url params
    let prefilledValues: IValues = useMemo(() => {
        const prefill = searchParams.get("prefill");
        if (prefill && !contentId && configuration) {
            const notValidatedPrefill = JSON.parse(prefill);
            const validator = getSchemaValidation(configuration.entity.fields as ISchema, {mode: FormValidationModes.edit, forceOptional: true});
            try {
                const validatedData = validator.validateSync(notValidatedPrefill);
                return validatedData as IValues;
            } catch (e: any) {
                console.log("The prefill data is not valid", e.message);
                return {_hid: ""};
            }
        }
        return {_hid: ""};
    }, [searchParams, configuration, contentId])


    // Reload content when content:update appears
    useSystemEvents("content:update", (updateEvent) => {
        if (updateEvent && updateEvent.id === contentId) {
            reloadValues();
        }
    });

    const collaborationId = !configuration ? undefined
        : contentId ? configuration._hid + "__" + contentId
        : configuration._hid + "__" + Math.round(new Date().getTime()/1000);
        
    return (
        <Section>
            <SectionHeader
                title={t(form.label)}
                subtitle={form.description ? t(form.description) : undefined}
                actions={
                    <>
                        <LoadingButton
                            startIcon={<SaveIcon />}
                            onClick={() => { 
                                if (actionRef.current) { 
                                    setSaving(true); 
                                    actionRef.current.saved((success) => {
                                        setSaving(false);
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

            {/* LOADING FORM SCREEN */}
            {(!configuration || !((contentId && loadedValues) || contentId === undefined)) && <LoadingConfiguration />}

            {/* DISPLAY FORM */}
            {configuration && ((contentId && loadedValues) || contentId === undefined) && <div>
                    <Form
                        hid={configuration._hid}
                        name={configuration.name}
                        schema={configuration.entity.fields}
                        layouts={configuration.layouts}
                        actionRef={actionRef}
                        values={{...prefilledValues, ...loadedValues}}
                        onSubmit={async (values, dispatch) => {
                            let valuesToSend: any = {
                                ...values,
                            }
                            delete valuesToSend._hid;
                            try {
                                // Create Content
                                if (!contentId) {
                                   const result = await Axios.post<IValues>(`${Config.backend_uri}/content/${getBundleName(configuration.entity.bundle)}/${configuration.entity.name}`, valuesToSend);
                                    notify({type: "NEW", notification: {
                                        title: configuration.entity.label,
                                        message: `Saved a new entry`,
                                    }});
                                    setContentId({contentId: result.data._hid.toString()});
                                }

                                // update content
                                if (contentId) {
                                    await Axios.put(`${Config.backend_uri}/content/${getBundleName(configuration.entity.bundle)}/${configuration.entity.name}/${contentId}`, valuesToSend);
                                    notify({type: "NEW", notification: {
                                        title: configuration.entity.label,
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
                                    title: `Could not save ${configuration.entity.label}`,
                                    message: e.message,
                                }})

                                throw e;
                            }

                        }}
                        collaborationId={collaborationId}
                        formCollaborationEditorsWrapper={FormCollaborationEditorsWrapper}
                        contextKey={"formValues"}
                        configuration={{mode: contentId && loadedValues ? FormValidationModes.edit : FormValidationModes.create}}
                    />
            </div>}
            </SectionContent>
        </Section>
    );

}

export default FormSection;