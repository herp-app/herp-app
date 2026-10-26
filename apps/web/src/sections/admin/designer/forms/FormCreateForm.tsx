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
import { buildCreateSchema } from "../_shared/buildCreateSchema";
import { getHid } from "../../../../utils/helper";

/**
 * @file Create form for a Form; opens the form designer after save.
 */

/** Create form for a Form. After save, navigates to `formDesigner` for the
 *  newly created form. Mirrors `DisplayCreateForm`: passes the new form as
 *  `item` to `go(menu, item)` so `useTabNavigate` sets the contentId
 *  synchronously with the navigation — calling `go(menu)` first + setting the
 *  contentId separately would lose it on the route bridge. */
export default function FormCreateForm() {
    const t = useT();
    const {data: schemaLoaded } = useConfiguration<{schema: ISchema}>("/forms/schema");
    const formRef = useRef<FormActionRef>(null);
    const { go } = useTabNavigate();
    const adminContext = useDataContextById<IDataContextAdmin>("admin");

    if (!schemaLoaded) {
        return <LoadingConfiguration />
    }

    // Allow-list: only user-fillable creation fields. Designer-only settings
    // (layouts, headerTitle, actions, actionLayout, …) are excluded by NOT being
    // on the list.
    const createSchema = buildCreateSchema(schemaLoaded.schema, {
        omitEntityAndBundle: !!adminContext?.entity,
    });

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
                schema={createSchema}
                onSubmit={async (values) => {
                    let formToSave = {
                        ...values,
                        entity: values.entity ? values.entity : adminContext?.entity?._hid,
                        bundle: values.bundle ? values.bundle : adminContext?.entity?.bundle,
                    }
                    try {
                        const newForm = await Axios.post<IValues>(`${Config.backend_uri}/forms`, formToSave);

                        if (newForm?.data?._hid) {
                            go(getAdminMenu("formDesigner"), { _hid: getHid(newForm.data._hid) });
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
