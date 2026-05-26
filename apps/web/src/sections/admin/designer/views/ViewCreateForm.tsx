import type { FormActionRef } from "../../../../components/forms/FormAction";
import type IDataContextAdmin from "../../IDataContextAdmin";
import type { ISchema, IValues } from "herp-types";
import { Button } from "@mui/material";
import { useRef } from "react";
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

    if (!schemaLoaded) {
        return <LoadingConfiguration />;
    }

    let schema = schemaLoaded.schema;
    delete schema._hid;
    delete schema.type;
    // viewType is picked via the tile chooser inside the designer — not on create.
    delete schema.viewType;
    delete schema.actions;
    delete schema.filterSchema;
    if (adminContext?.entity) {
        delete schema.entity;
        delete schema.bundle;
    }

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
            <Form
                hid={"viewConfigurationCreate"}
                key={"viewConfigurationCreate"}
                name="viewConfigurationCreate"
                schema={schemaLoaded.schema}
                onSubmit={async (values) => {
                    let viewToSave = {
                        ...values,
                        entity: values.entity ? values.entity : adminContext?.entity?._hid,
                        bundle: values.bundle ? values.bundle : adminContext?.entity?.bundle,
                        viewType: {},
                    };
                    try {
                        const newView = await Axios.post<IValues>(`${Config.backend_uri}/views`, viewToSave);

                        if (newView?.data?._hid) {
                            go(getAdminMenu("viewDesigner"), { _hid: newView.data._hid.toString() });
                        }
                    } catch (e) {
                        console.log("Error creating a view", viewToSave);
                    }
                }}
                actionRef={formRef}
            />
        </SectionContent>
    </Section>;
}
