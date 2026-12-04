import type { IAppNodeEndpoint, IAppReviewData } from "herp-types";
import { Stack, Text } from "herp-ui";
import { useT } from "../../../../components/translation/Translation";
import AppReleaseNotes from "../shared/AppReleaseNotes";
import { unitLabelOf } from "../shared/appReviewLabels";
import ReviewAlsoActivates from "./review/ReviewAlsoActivates";
import ReviewConfigurationTree from "./review/ReviewConfigurationTree";
import ReviewMigrations from "./review/ReviewMigrations";
import { ReviewActAsUser, ReviewPublicApi } from "./review/ReviewNotices";
import ReviewPermissions from "./review/ReviewPermissions";
import ReviewPorts from "./review/ReviewPorts";
import ReviewRequirements from "./review/ReviewRequirements";
import ReviewSidecars from "./review/ReviewSidecars";
import ReviewWorkflowNodes from "./review/ReviewWorkflowNodes";
import { changesOf, groupByBundle } from "./review/reviewConfiguration";
import u from "../../../../ui/layout/utils.module.css";

/**
 * @file Review of what an app install, update or later activation of features applies, shown by
 * the wizards before the operator consents. This file only puts the sections together. Each
 * section is a component in `review/`. The choice of features is not part of it: the wizards show
 * the Features section above the review, so it stays while the answer to a new choice loads.
 */

/**
 * The review of an install or update: release notes, what the run also switches on in other apps,
 * what the cores of the package require, permissions, what every user gets (install only), the
 * ask to act as the user, the public api, ports, sidecars, workflow nodes, configuration and
 * migrations. The install and the update wizard show the same review. Release notes come only
 * with an update: they say what changed from the version before, and the core sends none for an
 * install. Other apps and requirements come right after them, so the operator sees first when a
 * run writes into another app.
 *
 * In activation mode (switching on features of an installed app) the review shows only the other
 * apps, the requirements, the configuration and the migrations. The answer still carries what the
 * manifest asks for, but an activation changes none of it.
 *
 * A section the app delivers nothing for is left out, and an app that delivers nothing gets one
 * line that says so. Release notes, other apps and requirements count as something delivered.
 */
export default function AppInstallReview({ data, nodes = [], sidecarChoice, managed = true, activation = false }: {
    data: IAppReviewData;
    nodes?: Array<IAppNodeEndpoint>;
    /** The choice of optional sidecars the install or update applies. Without it an optional sidecar shows its default. */
    sidecarChoice?: Record<string, boolean>;
    /** Whether herp runs the app. Only then are its sidecars started. */
    managed?: boolean;
    /** Whether the review is of a later activation of features: then the manifest sections are left out. */
    activation?: boolean;
}) {
    const t = useT();
    const releases = data.releaseNotes ?? [];
    const permissions = data.permissions ?? [];
    const migrations = data.migrations ?? [];
    const ingress = data.manifest?.ingress ?? [];
    const sidecars = data.sidecars ?? [];
    const alsoActivates = data.alsoActivates ?? [];
    const requirements = data.requirements ?? [];
    const configurations = data.configurations ?? [];
    const configurationBundles = groupByBundle(configurations);
    // The change of each document by the document: an owner and a dock may share one hid.
    const changes = changesOf(configurations, data.changes ?? []);

    // What the default user role gets. Only a first install grants it, so an update shows none.
    const userRolePermissions = data.version === undefined ? data.userRolePermissions ?? [] : [];

    // A row of the configuration and a migration name the feature that delivers them.
    const featureLabelOf = (hid: string) => unitLabelOf(data, hid);
    const featureOf = (hid: string) => data.features?.find((feature) => feature.hid === hid);

    // The release notes and what the manifest asks for. An activation changes none of it, so it
    // shows none of it.
    const manifestDeliversNothing = releases.length === 0
        && permissions.length === 0
        && userRolePermissions.length === 0
        && ingress.length === 0
        && sidecars.length === 0
        && nodes.length === 0
        && data.actAsUser !== true
        && data.publicApi === undefined;

    const deliversNothing = (activation || manifestDeliversNothing)
        && alsoActivates.length === 0
        && requirements.length === 0
        && configurationBundles.length === 0
        && migrations.length === 0;

    if (deliversNothing) {
        return <Text variant="body2" color="muted">{t("This app does not deliver anything.")}</Text>;
    }

    return (
        <Stack spacing={3}>
            {!activation && releases.length > 0 && (
                <div>
                    <Text className={u.mb05} variant="subtitle2">{t("What the app says about this")}</Text>
                    <AppReleaseNotes releases={releases} images={data.releaseImages} />
                </div>
            )}
            <ReviewAlsoActivates review={data} />
            <ReviewRequirements review={data} />
            {!activation && (
                <>
                    <ReviewPermissions permissions={permissions} />
                    <ReviewPermissions
                        permissions={userRolePermissions}
                        title={t("Every user gets these permissions")}
                        hint={t("The install adds them to the default user role, so users can work with the content of the app. You can change the role afterwards.")}
                    />
                    {data.actAsUser === true && <ReviewActAsUser />}
                    {data.publicApi !== undefined && <ReviewPublicApi prefix={data.publicApi.prefix} />}
                    <ReviewPorts ingress={ingress} />
                    <ReviewSidecars sidecars={sidecars} sidecarChoice={sidecarChoice} managed={managed} />
                    <ReviewWorkflowNodes nodes={nodes} />
                </>
            )}
            <ReviewConfigurationTree bundles={configurationBundles} changes={changes} featureLabelOf={featureLabelOf} />
            <ReviewMigrations migrations={migrations} featureOf={featureOf} />
        </Stack>
    );
}
