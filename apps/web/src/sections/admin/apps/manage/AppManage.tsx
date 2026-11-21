import type { IAppDocs } from "herp-types";
import { useCallback, useMemo, useState } from "react";
import { Avatar } from "@mui/material";
import ExtensionIcon from "@mui/icons-material/Extension";
import { useDataContextById } from "../../../../app/dataContext/DataContext";
import Section from "../../../../ui/section/Section";
import SectionContent from "../../../../ui/section/SectionContent";
import SectionHeader from "../../../../ui/section/SectionHeader";
import useConfiguration from "../../../../utils/useConfiguration";
import { assetPreviewUrl } from "../../../../components/assets/assetUtils";
import Layout from "../../../../components/layout/Layout";
import AppManageWizard from "./AppManageWizard";
import AppManageTaskRunner from "./AppManageTaskRunner";
import AppManageLifecycle from "./lifecycle/AppManageLifecycle";
import AppManageSettings from "./AppManageSettings";
import AppManageGeneral from "./AppManageGeneral";
import AppManageInfo from "./AppManageInfo";
import AppManageDocs from "./docs/AppManageDocs";
import AppManageLogs from "./containerLog/AppManageLogs";
import useAppHealthPoll from "../shared/useAppHealthPoll";
import { type AppManageApp, type AppManageTabId, appManageDefaultTabOf, appManageTabsOf, buildAppManageLayout } from "./appManageLayout";
import { APP_DOCS_STALE_TIME } from "../shared/appQueries";

/**
 * @file The page of one app. The layout and the rules for its tabs are in appManageLayout.ts, this
 * file fills the slots. The header holds the install or update wizard.
 * The queries of the app are loaded again by the global `app:state` refresh (useLiveQueryRefresh).
 */

/**
 * A docs read that fails (a broken package, an app that is gone) is shown on Info, not in the bar.
 * The answer is read again on a visit after a minute. An external app that was offline answers no
 * docs, and registering it does not refresh this query.
 */
const DOCS_QUERY_OPTIONS = {
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: APP_DOCS_STALE_TIME,
    meta: { quietStatuses: [400, 403, 503] },
};

const AppManage = () => {
    const appId = useDataContextById<{_hid: string; contentId: string}>("contentId")?.contentId;
    // The admin routing keeps this page mounted when it goes from one app to another.
    return <AppManagePage key={appId} appId={appId} />;
}

/**
 * The page body of one app. Info opens first. After an install the page jumps to Configuration
 * when the app has it, else to Documentation. It does this by mounting the layout anew with
 * another `defaultTab` (key). The tab is worked out once, when the install dialog closes, so a
 * later update or redeploy does not jump again.
 *
 * The settings are mounted anew whenever the record brings another settings schema, so they are
 * read again with it.
 */
function AppManagePage({ appId }: { appId?: string }) {
    const {data: app, refetch} = useConfiguration<AppManageApp>(appId ? `/apps/${appId}` : undefined);
    const {data: docs, error: docsFailure} = useConfiguration<IAppDocs>(appId ? `/apps/${appId}/docs` : undefined, DOCS_QUERY_OPTIONS);
    const docsError = docsFailure ? (docsFailure.response?.data?.message ?? docsFailure.message) : undefined;
    // Polls the health for a short time after the app's state changed, so a container that is
    // still starting shows up as online without a manual re-check.
    const healthPollUntil = useAppHealthPoll(app);
    /** The tab worked out when the dialog of an install closed. Unset before any install. */
    const [installTab, setInstallTab] = useState<AppManageTabId>();

    const installed = app?.installed === true;
    const tabs = useMemo(() => (app ? appManageTabsOf(app, docs) : []), [app, docs]);
    const defaultTab = installTab ?? appManageDefaultTabOf(tabs, false);

    const onChanged = useCallback(() => { refetch(); }, [refetch]);
    const onInstalled = useCallback(() => {
        setInstallTab(appManageDefaultTabOf(tabs, true));
    }, [tabs]);
    const configuration = useMemo(
        () => [buildAppManageLayout({ tabs, defaultTab, installed })],
        [tabs, defaultTab, installed],
    );

    if (!app) {
        return <>
            Loading app data
        </>
    }

    const slotOverrides = {
        general: <AppManageGeneral app={app} healthPollUntil={healthPollUntil} />,
        lifecycle: <AppManageLifecycle app={app} onChanged={onChanged} />,
        tasks: installed ? <AppManageTaskRunner app={app} /> : null,
        readme: <AppManageInfo app={app} docs={docs} docsError={docsError} />,
        documentation: tabs.includes("docs") && docs?.documentation
            ? <AppManageDocs pages={docs.documentation.pages} images={docs.images} />
            : null,
        settings: tabs.includes("settings")
            ? <AppManageSettings key={JSON.stringify(app.settingsSchema)} app={app} />
            : null,
        logs: tabs.includes("logs") ? <AppManageLogs app={app} /> : null,
    };

    return <Section>
        <SectionHeader
            title={`Manage App ${app.label}`}
            avatar={app.icon
                ? <Avatar src={assetPreviewUrl(String(app.icon))} alt={String(app.label ?? app.name ?? "")} variant="rounded" sx={{ width: 48, height: 48 }}>
                    <ExtensionIcon />
                </Avatar>
                : undefined}
            actions={<AppManageWizard app={app} onChanged={onChanged} onInstalled={onInstalled} />}
        />
        <SectionContent>
            <Layout key={defaultTab} elements={[]} configuration={configuration} slotOverrides={slotOverrides} />
        </SectionContent>
    </Section>
}

export default AppManage;
