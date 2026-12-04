import type { FormActionRef } from "../../../../components/forms/FormAction";
import { Button } from "herp-ui";
import type IDataContextAdmin from "../../IDataContextAdmin";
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
import { queryClient } from "../../../../Initializer";
import useTabNavigate from "../../../../app/tabs/useTabNavigate";
import { getAdminMenu } from "../../adminMenuItems";
import { useDataContextById } from "../../../../app/dataContext/DataContext";
import { getHid } from "../../../../utils/helper";
import schemaWithoutFeature from "../../../../utils/schemaWithoutFeature";

/**
 * @file Create form for a Timeline; opens the timeline designer after save.
 */

/**
 * Create form for a Timeline. Mirrors `DisplayCreateForm`: loads the Timeline
 * schema, captures only the identity fields (name/label/description) — the
 * sources, plug-ins and actions are configured afterwards in the designer.
 * `target`/`bundle` are taken from the admin DataContext entity (the card lives
 * on an entity), so they are hidden here. `feature` is hidden too: a delivery or
 * the yml sets it, so the form shows no input for it, and a designer save never
 * sets or changes it. POSTs to `/timelines` and navigates to `timelineDesigner`
 * for the new timeline.
 */
export default function TimelineCreateForm() {
    const t = useT();
    const { data: schemaLoaded } = useConfiguration<{ schema: ISchema }>("/timelines/schema");
    const formRef = useRef<FormActionRef>(null);
    const { go } = useTabNavigate();
    const adminContext = useDataContextById<IDataContextAdmin>("admin");
    const onEntity = !!adminContext?.entity;
    // A copy, built once per loaded schema: schemaWithoutFeature says why the Form needs one object.
    const schema = useMemo(() => {
        if (!schemaLoaded) return undefined;
        const copy = schemaWithoutFeature(schemaLoaded.schema);
        delete copy._hid;
        delete copy.type;
        // Configured in the designer, not at creation time.
        delete copy.sources;
        delete copy.actions;
        if (onEntity) {
            delete copy.target;
            delete copy.bundle;
        }
        return copy;
    }, [schemaLoaded, onEntity]);

    if (!schema) {
        return <LoadingConfiguration />;
    }

    return <Section>
        <SectionHeader
            title={t('Create a new timeline')}
            actions={<>
                <Button onClick={() => formRef.current?.saved()}><T>Save</T></Button>
            </>}
        />
        <SectionContent>
            <Form
                hid={"timelineConfigurationCreate"}
                key={"timelineConfigurationCreate"}
                name="timelineConfigurationCreate"
                schema={schema}
                onSubmit={async (values) => {
                    const timelineToSave = {
                        ...values,
                        target: values.target ? values.target : adminContext?.entity?._hid,
                        bundle: values.bundle ? values.bundle : adminContext?.entity?.bundle,
                        // Default to the two built-in sources; refined in the designer.
                        sources: values.sources ?? { versions: true, comments: true },
                    };
                    try {
                        const created = await Axios.post<IValues>(`${Config.backend_uri}/timelines`, timelineToSave);
                        // Refresh cached timeline lists (e.g. the per-entity overview).
                        queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey?.[0] ?? "").startsWith("/timelines") });
                        if (created?.data?._hid) {
                            go(getAdminMenu("timelineDesigner"), { _hid: getHid(created.data._hid) });
                        }
                    } catch (e) {
                        console.log("Error creating a timeline", timelineToSave);
                    }
                }}
                actionRef={formRef}
            />
        </SectionContent>
    </Section>;
}
