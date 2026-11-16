import type { IAppDocs } from "herp-types";
import { useCallback, useMemo, useState } from "react";
import { Avatar } from "@mui/material";
import ExtensionIcon from "@mui/icons-material/Extension";
import { useDataContextById } from "../../../app/dataContext/DataContext";
import Section from "../../../ui/section/Section";
import SectionContent from "../../../ui/section/SectionContent";
import SectionHeader from "../../../ui/section/SectionHeader";
import useConfiguration from "../../../utils/useConfiguration";
import { assetPreviewUrl } from "../../../components/assets/assetUtils";
import Layout from "../../../components/layout/Layout";
import AppManageWizard from "./AppManageWizard";
import AppManageTaskRunner from "./AppManageTaskRunner";
import AppManageLifecycle from "./AppManageLifecycle";
import AppManageSettings from "./AppManageSettings";
import AppManageGeneral from "./AppManageGeneral";
import AppManageInfo from "./AppManageInfo";
import AppManageDocs from "./AppManageDocs";
import AppManageLogs from "./AppManageLogs";
import useAppHealthPoll from "./useAppHealthPoll";
import { type AppManageApp, type AppManageTabId, appManageDefaultTabOf, appManageTabsOf, buildAppManageLayout } from "./appManageLayout";

/**
 * @file The page of one app, built from a layout in code (appManageLayout). The header holds the
 * install or update wizard. The left column holds the general card (health and facts), the
 * lifecycle (container, drift repair, uninstall) and the tasks. The right column holds the tabs
 * Info (description, readme, release note of the running version), Documentation when the app
 * ships docs pages, Configuration with the settings when the viewer may use it, and Container log
 * for an app the core runs when the viewer holds App logs. The tabs are
 * worked out from the app record and its docs (`GET /apps/:id/docs`) after every change. A docs
 * read that fails is quiet (no system-log bar) and Info says why. The docs are read again on a
 * visit after a minute. The settings are mounted anew
 * whenever the record brings another settings schema, so they are read again with it.
 *
 * Info opens first, and only the open tab is mounted. After an install the page jumps to
 * Configuration when the app has it, else to Documentation. The page does this by mounting the
 * layout anew with another `defaultTab` (key). The tab is worked out once, when the install dialog
 * closes, so a later update or redeploy that brings a settings schema does not jump again. The page
 * state belongs to one app. The body is keyed by the app id, so another app opens on Info again.
 *
 * The queries of the app are loaded again by the global `app:state` refresh (useLiveQueryRefresh).
 * This page only listens to that event to poll the health for a short time (useAppHealthPoll), so a
 * container that is still starting shows up as online without a manual re-check.
 */

/**
 * A docs read that fails (a broken package, an app that is gone) is shown on Info, not in the bar.
 * The answer is read again on a visit after a minute. An external app that was offline answers no
 * docs, and registering it does not refresh this query.
 */
const DOCS_QUERY_OPTIONS = {
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 60 * 1000,
    meta: { quietStatuses: [400, 403, 503] },
};

const AppManage = () => {
    const appId = useDataContextById<{_hid: string; contentId: string}>("contentId")?.contentId;
    // The admin routing keeps this page mounted when it goes from one app to another.
    return <AppManagePage key={appId} appId={appId} />;
}

function AppManagePage({ appId }: { appId?: string }) {
    const {data: app, refetch} = useConfiguration<AppManageApp>(appId ? `/apps/${appId}` : undefined);
    const {data: docs, error: docsFailure} = useConfiguration<IAppDocs>(appId ? `/apps/${appId}/docs` : undefined, DOCS_QUERY_OPTIONS);
    const docsError = docsFailure ? (docsFailure.response?.data?.message ?? docsFailure.message) : undefined;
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
