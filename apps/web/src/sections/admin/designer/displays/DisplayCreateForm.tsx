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
import { queryClient } from "../../../../Initializer";
import useTabNavigate from "../../../../app/tabs/useTabNavigate";
import { getAdminMenu } from "../../adminMenuItems";
import { useDataContextById } from "../../../../app/dataContext/DataContext";
import { buildCreateSchema } from "../_shared/buildCreateSchema";
import { getHid } from "../../../../utils/helper";

/**
 * @file Create form for a Display; opens the display designer after save.
 */

/** Create form for a Display. Mirrors `FormCreateForm`: loads the Display schema from the API,
 *  hides fields that are auto-supplied (`_hid`, `type`, `layouts`, plus `entity` + `bundle` when
 *  the entity is already in the admin DataContext), and POSTs to `/displays` on submit. After save,
 *  navigates to `displayDesigner` for the new display. */
export default function DisplayCreateForm() {
    const t = useT();
    const { data: schemaLoaded } = useConfiguration<{ schema: ISchema }>("/displays/schema");
    const formRef = useRef<FormActionRef>(null);
    const { go } = useTabNavigate();
    const adminContext = useDataContextById<IDataContextAdmin>("admin");

    if (!schemaLoaded) {
        return <LoadingConfiguration />;
    }

    // Allow-list: only user-fillable creation fields. Designer-only settings
    // (layouts, headerTitle, actions, …) are excluded by NOT being on the list.
    const createSchema = buildCreateSchema(schemaLoaded.schema, {
        omitEntityAndBundle: !!adminContext?.entity,
    });

    return <Section>
        <SectionHeader
            title={t('Create a new display')}
            subtitle={t('Display information to give the display a name and a meaning')}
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
                hid={"displayConfigurationCreate"}
                key={"displayConfigurationCreate"}
                name="displayConfigurationCreate"
                schema={createSchema}
                onSubmit={async (values) => {
                    let displayToSave = {
                        ...values,
                        entity: values.entity ? values.entity : adminContext?.entity?._hid,
                        bundle: values.bundle ? values.bundle : adminContext?.entity?.bundle,
                    };
                    try {
                        const newDisplay = await Axios.post<IValues>(`${Config.backend_uri}/displays`, displayToSave);
                        // Refresh cached display lists (e.g. the per-entity overview).
                        queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey?.[0] ?? "").startsWith("/displays") });

                        if (newDisplay?.data?._hid) {
                            // Pass the new display as `item` so useTabNavigate sets the contentId
                            // synchronously with the navigation (calling `go(menu)` without an item
                            // would `clearContentId` first and the bridge would re-sync to undefined).
                            go(getAdminMenu("displayDesigner"), { _hid: getHid(newDisplay.data._hid) });
                        }
                    } catch (e) {
                        console.log("Error creating a display", displayToSave);
                    }
                }}
                actionRef={formRef}
            />
        </SectionContent>
    </Section>;
}
