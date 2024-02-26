import { Button } from "@mui/material";
import { useRef } from "react";
import { ISchema } from "../../../../components/fields/ISchema";
import Form from "../../../../components/forms/Form";
import { FormActionRef } from "../../../../components/forms/FormAction";
import T, { t } from "../../../../components/translation/Translation";
import LoadingConfiguration from "../../../../ui/loadingIndicators/LoadingConfiguration";
import Section from "../../../../ui/section/Section";
import SectionContent from "../../../../ui/section/SectionContent";
import SectionHeader from "../../../../ui/section/SectionHeader";
import useConfiguration from "../../../../utils/useConfiguration";
import Axios from "axios";
import { IValues } from "../../../../app/IApp";
import Config from "../../../../Config";
import useMenuItem from "../../../../components/menus/useMenuItem";
import { getAdminMenu } from "../../adminMenuItems";
import { useDataContextById, useDataContextSet } from "../../../../app/dataContext/DataContext";
import IDataContextAdmin from "../../IDataContextAdmin";

export default function FormCreateForm() {
    const {data: schemaLoaded } = useConfiguration<{schema: ISchema}>("/forms/schema");
    const formRef = useRef<FormActionRef>(null);
    const {go} = useMenuItem(getAdminMenu("formDesigner"));
    const [, setContentId] = useDataContextSet("contentId");
    const adminContext = useDataContextById<IDataContextAdmin>("admin");
    
    if (!schemaLoaded) {
        return <LoadingConfiguration />
    }

    let schema = schemaLoaded.schema;
    delete schema._hid;
    delete schema.type;
    delete schema.layouts;
    if (adminContext?.entity) {
        delete schema.entity;
        delete schema.bundle;
    }

    return <Section>
        <SectionHeader
            title={t(`Create a new form`)}
            subtitle="Form information to give the form a name and a meaning"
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
                hid={"formConfiguratonCreate"}
                key={"formConfigurationCreate"}
                name="formConfigurationCreate"
                schema={schemaLoaded.schema}
                onSubmit={async (values) => {
                    let formToSave = {
                        ...values,
                        entity: values.entity ? values.entity : adminContext?.entity?._hid,
                        bundle: values.bundle ? values.bundle : adminContext?.entity?.bundle,
                    }
                    try {
                        const newForm = await Axios.post<IValues>(`${Config.backend_uri}/forms`, formToSave);

                        if (newForm?.data) {
                            setContentId({contentId: newForm.data._hid});
                            go();
                        }
                    } catch (e) {
                        console.log("Error creating a form", formToSave);
                    }
                }}
                actionRef={formRef}
            />
        </SectionContent>
    </Section>
    
}