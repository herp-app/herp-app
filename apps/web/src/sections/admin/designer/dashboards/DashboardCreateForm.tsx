import type { FormActionRef } from "../../../../components/forms/FormAction";
import { Button } from "herp-ui";
import type { ISchema, IValues } from "herp-types";
import { useMemo, useRef } from "react";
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
import { getHid } from "../../../../utils/helper";
import schemaWithoutFeature from "../../../../utils/schemaWithoutFeature";

/**
 * @file Create form for a Dashboard; opens the dashboard designer after save.
 */

/** Create form for a Dashboard. Loads the Dashboard schema from the API,
 *  hides fields that are auto-supplied (`_hid`, `type`, `layouts`) and
 *  `feature` (a delivery or the yml sets it, so the form shows no input for
 *  it, and a designer save never sets or changes it), and
 *  POSTs to `/dashboards` on submit. After save, navigates to
 *  `dashboardDesigner` for the new dashboard. */
export default function DashboardCreateForm() {
    const t = useT();
    const { data: schemaLoaded } = useConfiguration<{ schema: ISchema }>("/dashboards/schema");
    const formRef = useRef<FormActionRef>(null);
    const { go } = useTabNavigate();
    // A copy, built once per loaded schema: schemaWithoutFeature says why the Form needs one object.
    const schema = useMemo(() => {
        if (!schemaLoaded) return undefined;
        const copy = schemaWithoutFeature(schemaLoaded.schema);
        delete copy._hid;
        delete copy.type;
        delete copy.layouts;
        return copy;
    }, [schemaLoaded]);

    if (!schema) {
        return <LoadingConfiguration />;
    }

    return <Section>
        <SectionHeader
            title={t('Create a new dashboard')}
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
                hid={"dashboardConfigurationCreate"}
                key={"dashboardConfigurationCreate"}
                name="dashboardConfigurationCreate"
                schema={schema}
                onSubmit={async (values) => {
                    try {
                        const newDashboard = await Axios.post<IValues>(`${Config.backend_uri}/dashboards`, values);

                        if (newDashboard?.data?._hid) {
                            // Pass the new dashboard as `item` so useTabNavigate sets the contentId
                            // synchronously with the navigation (calling `go(menu)` without an item
                            // would `clearContentId` first and the bridge would re-sync to undefined).
                            go(getAdminMenu("dashboardDesigner"), { _hid: getHid(newDashboard.data._hid) });
                        }
                    } catch (e) {
                        console.log("Error creating a dashboard", values);
                    }
                }}
                actionRef={formRef}
            />
        </SectionContent>
    </Section>;
}
