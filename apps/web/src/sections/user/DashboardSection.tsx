import type { IDashboard } from "herp-types";
import Section from "../../ui/section/Section";
import SectionHeader from "../../ui/section/SectionHeader";
import SectionContent from "../../ui/section/SectionContent";
import { useT } from "../../components/translation/Translation";
import useConfiguration from "../../utils/useConfiguration";
import LoadingConfiguration from "../../ui/loadingIndicators/LoadingConfiguration";
import Layout from "../../components/layout/Layout";
import { dashboardSlotOverridesOf } from "../../components/dashboards/dashboardSlotOverrides";
import { PageAreaTargetProvider, usePageHostTargets } from "../../ui/section/PageAreaTargetContext";
import PageHostRail from "../../ui/section/PageHostRail";

/**
 * @file Section that shows a saved Dashboard: loads its configuration and renders its layouts with
 * the code widgets of its slots. Like the form and display sections it is a page host, so the
 * layout's page areas land in the page header (media, meta) and the page's right sidebar (rail).
 */

type Props = {
    dashboard: {
        name: string;
        _hid: string;
        type: "dashboard";
        bundle: string;
        label: string;
        description?: string;
    }
}

/**
 * Runtime mount for a saved Dashboard. Loads the dashboard config from
 * `/dashboards/<hid>` and renders its layouts via the standard `Layout`
 * dispatcher with an empty `elements` array (no host field components —
 * dashboards host only standalone variants whose renderers fetch their
 * own data via `LAYOUT_ELEMENT_RENDERERS`).
 *
 * Mirrors `DisplaySection` minus the entity / content-record fetch,
 * including the page-area targets.
 */
const DashboardSection = (props: Props) => {
    const t = useT();
    const { dashboard } = props;
    const { data: configuration } = useConfiguration<IDashboard>('/dashboards/' + dashboard._hid);
    const pageHost = usePageHostTargets({});
    const { targets: pageTargets, headerMedia, headerMeta } = pageHost;

    return (
        <Section>
            <SectionHeader
                title={t(dashboard.label)}
                subtitle={dashboard.description ? t(dashboard.description) : undefined}
                avatar={headerMedia}
                meta={headerMeta}
            />
            <SectionContent>
                <PageHostRail host={pageHost}>
                {!configuration && <LoadingConfiguration />}
                {configuration && (
                    <PageAreaTargetProvider value={pageTargets}>
                        <Layout
                            configuration={configuration.layouts ?? []}
                            elements={[]}
                            // Code widgets for slots configuration cannot express (e.g. the System
                            // dashboard's core status) — nothing for ordinary dashboards.
                            slotOverrides={dashboardSlotOverridesOf(dashboard._hid)}
                        />
                    </PageAreaTargetProvider>
                )}
                </PageHostRail>
            </SectionContent>
        </Section>
    );
}

export default DashboardSection;
