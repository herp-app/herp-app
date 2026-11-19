import type { FormActionRef } from "../../../../components/forms/FormAction";
import { Alert } from "herp-ui";
import type IDataContextAdmin from "../../IDataContextAdmin";
import type { ISchema, IValues } from "herp-types";
import { Box, Button } from "@mui/material";
import { useRef, useState } from "react";
import Form from "../../../../components/forms/Form";
import T, { useT } from "../../../../components/translation/Translation";
import LoadingConfiguration from "../../../../ui/loadingIndicators/LoadingConfiguration";
import Section from "../../../../ui/section/Section";
import SectionContent from "../../../../ui/section/SectionContent";
import SectionHeader from "../../../../ui/section/SectionHeader";
import useConfiguration from "../../../../utils/useConfiguration";
import Axios from "axios";
import Config from "../../../../Config";
import useTabNavigate from "../../../../app/tabs/useTabNavigate";
import { getAdminMenu } from "../../adminMenuItems";
import { useDataContextById } from "../../../../app/dataContext/DataContext";
import { buildCreateSchema } from "../_shared/buildCreateSchema";
import { getHid } from "../../../../utils/helper";

/**
 * @file Create form for a View; opens the view designer after save.
 */

/** Create form for a View. Mirrors `DisplayCreateForm`: loads the View schema from the API,
 *  hides fields that are auto-supplied (`_hid`, `type`, `viewType`, plus `entity` + `bundle`
 *  when the entity is already in the admin DataContext), and POSTs to `/views` on submit.
 *  After save, navigates to `viewDesigner` for the new view so the user can pick a viewType. */
export default function ViewCreateForm() {
    const t = useT();
    const { data: schemaLoaded } = useConfiguration<{ schema: ISchema }>("/views/schema");
    const formRef = useRef<FormActionRef>(null);
    const { go } = useTabNavigate();
    const adminContext = useDataContextById<IDataContextAdmin>("admin");
    const [submitError, setSubmitError] = useState<string | undefined>(undefined);

    if (!schemaLoaded) {
        return <LoadingConfiguration />;
    }

    // Allow-list: only user-fillable creation fields. Designer-only settings
    // (viewType, actions, filterSchema, defaultFilter / defaultSort /
    // defaultLimit, …) are excluded by NOT being on the list.
    const createSchema = buildCreateSchema(schemaLoaded.schema, {
        omitEntityAndBundle: !!adminContext?.entity,
    });

    return <Section>
        <SectionHeader
            title={t('Create a new view')}
            subtitle={t('View information to give the view a name and a meaning')}
            actions={<>
                <Button onClick={() => {
                    if (formRef.current) {
                        formRef.current.saved();
                    }
                }}><T>Save</T></Button>
            </>}
        />
        <SectionContent>
            {submitError && (
                <Box sx={{ mb: 2 }}>
                    <Alert severity="error" onClose={() => setSubmitError(undefined)}>
                        {submitError}
                    </Alert>
                </Box>
            )}
            <Form
                hid={"viewConfigurationCreate"}
                key={"viewConfigurationCreate"}
                name="viewConfigurationCreate"
                schema={createSchema}
                onSubmit={async (values) => {
                    let viewToSave = {
                        ...values,
                        entity: values.entity ? values.entity : adminContext?.entity?._hid,
                        bundle: values.bundle ? values.bundle : adminContext?.entity?.bundle,
                        viewType: {},
                    };
                    try {
                        setSubmitError(undefined);
                        const newView = await Axios.post<IValues>(`${Config.backend_uri}/views`, viewToSave);

                        if (newView?.data?._hid) {
                            go(getAdminMenu("viewDesigner"), { _hid: getHid(newView.data._hid) });
                        }
                    } catch (e) {
                        // Surface the server's explanation when available
                        // (e.g. "view already exists", missing entity, …);
                        // fall back to a generic message otherwise.
                        const serverMsg = (e as { response?: { data?: { message?: string } } })
                            ?.response?.data?.message;
                        const fallback = (e as { message?: string })?.message;
                        setSubmitError(serverMsg || fallback || t('Failed to create the view.'));
                    }
                }}
                actionRef={formRef}
            />
        </SectionContent>
    </Section>;
}
