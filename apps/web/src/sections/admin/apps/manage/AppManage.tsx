import type { IAppDocs } from "herp-types";
import { useCallback, useMemo, useState } from "react";
import { Avatar, Icon } from "herp-ui";
import { useDataContextById } from "../../../../app/dataContext/DataContext";
import { useT } from "../../../../components/translation/Translation";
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
import AppManageFeatures from "./features/AppManageFeatures";
import useAppHealthPoll from "../shared/useAppHealthPoll";
import useAppReview from "../shared/useAppReview";
import { type AppManageApp, type AppManageTabId, appManageDefaultTabOf, appManageTabsOf, buildAppManageLayout } from "./appManageLayout";
import { APP_DOCS_STALE_TIME, FEATURE_REVIEW_QUIET_STATUSES, appFeatureReviewPath } from "../shared/appQueries";

/**
 * @file The page of one app. The layout and the rules for its tabs are in appManageLayout.ts, this
 * file fills the slots and decides whether the Features tab is there. The header holds the install
 * or update wizard.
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
 *
 * The Features tab is there only for an installed app whose package has features (`hasFeatures`
 * of the record). Only then the page reads the review of its features without a choice. It reads
 * it here and not in the tab, so it knows whether the tab is there before it is opened. A viewer
 * who may not install apps gets a 403 and no tab. Any other refusal keeps the tab, which says why.
 * The tab is keyed by its id and an activation leaves `installed` and `hasFeatures` alone, so the
 * open tab, and the dialog it opened, stay while the app and its features are read again after a
 * run.
 */
function AppManagePage({ appId }: { appId?: string }) {
    const t = useT();
    const {data: app, refetch} = useConfiguration<AppManageApp>(appId ? `/apps/${appId}` : undefined);
    const {data: docs, error: docsFailure} = useConfiguration<IAppDocs>(appId ? `/apps/${appId}/docs` : undefined, DOCS_QUERY_OPTIONS);
    const docsError = docsFailure ? (docsFailure.response?.data?.message ?? docsFailure.message) : undefined;
    // Polls the health for a short time after the app's state changed, so a container that is
    // still starting shows up as online without a manual re-check.
    const healthPollUntil = useAppHealthPoll(app);
    /** The tab worked out when the dialog of an install closed. Unset before any install. */
    const [installTab, setInstallTab] = useState<AppManageTabId>();

    const installed = app?.installed === true;
    const readsFeatures = installed && app?.hasFeatures === true;
    const featureReview = useAppReview(appFeatureReviewPath(appId ?? ""), undefined, {
        enabled: readsFeatures,
        quietStatuses: FEATURE_REVIEW_QUIET_STATUSES,
    });
    const features = readsFeatures && featureReview.error?.response?.status !== 403;

    const tabs = useMemo(() => (app ? appManageTabsOf(app, docs, { features }) : []), [app, docs, features]);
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
            {t("Loading app data")}
        </>
    }

    const slotOverrides = {
        general: <AppManageGeneral app={app} healthPollUntil={healthPollUntil} />,
        lifecycle: <AppManageLifecycle app={app} onChanged={onChanged} />,
        tasks: installed ? <AppManageTaskRunner app={app} /> : null,
        readme: <AppManageInfo app={app} docs={docs} docsError={docsError} />,
        features: tabs.includes("features") && appId ? <AppManageFeatures appId={appId} review={featureReview} /> : null,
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
            title={`${t("Manage App")} ${app.label}`}
            avatar={app.icon
                ? <Avatar src={assetPreviewUrl(String(app.icon))} alt={String(app.label ?? app.name ?? "")} variant="rounded" size="large">
                    <Icon name="extension" />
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
