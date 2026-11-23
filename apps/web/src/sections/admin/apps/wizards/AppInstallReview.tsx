import type { IAppNodeEndpoint, IAppReviewData } from "herp-types";
import { Text } from "herp-ui";
import { Box, Stack } from "@mui/material";
import { useT } from "../../../../components/translation/Translation";
import AppReleaseNotes from "../shared/AppReleaseNotes";
import ReviewConfigurationTree from "./review/ReviewConfigurationTree";
import ReviewMigrations from "./review/ReviewMigrations";
import { ReviewActAsUser, ReviewPublicApi } from "./review/ReviewNotices";
import ReviewPermissions from "./review/ReviewPermissions";
import ReviewPorts from "./review/ReviewPorts";
import ReviewSidecars from "./review/ReviewSidecars";
import ReviewWorkflowNodes from "./review/ReviewWorkflowNodes";
import { type ChangeMap, dockedHidsOf, groupByBundle } from "./review/reviewConfiguration";
import u from "../../../../ui/layout/utils.module.css";

/**
 * @file Review of what an app install or update applies, shown by both wizards before the operator
 * consents. This file only puts the sections together. Each section is a component in `review/`.
 */

/**
 * The review of an install or update: release notes, permissions, what every user gets (install
 * only), the ask to act as the user,
 * the public api, ports, sidecars, workflow nodes, configuration and migrations. The install and
 * the update wizard show the same review. Release notes come only with an update: they say what
 * changed from the version before, and the core sends none for an install.
 *
 * A section the app delivers nothing for is left out, and an app that delivers nothing gets one
 * line that says so. Release notes count as something delivered.
 */
export default function AppInstallReview({ data, nodes = [], sidecarChoice, managed = true }: {
    data: IAppReviewData;
    nodes?: Array<IAppNodeEndpoint>;
    /** The choice of optional sidecars the install or update applies. Without it an optional sidecar shows its default. */
    sidecarChoice?: Record<string, boolean>;
    /** Whether herp runs the app. Only then are its sidecars started. */
    managed?: boolean;
}) {
    const t = useT();
    const releases = data.releaseNotes ?? [];
    const permissions = data.permissions ?? [];
    const migrations = data.migrations ?? [];
    const ingress = data.manifest?.ingress ?? [];
    const sidecars = data.sidecars ?? [];
    const configurationBundles = groupByBundle(data.configurations ?? []);
    const changes: ChangeMap = new Map((data.changes ?? []).map((change) => [change.hid, change.kind]));
    const docked = dockedHidsOf(data.changes ?? []);

    // What the default user role gets. Only a first install grants it, so an update shows none.
    const userRolePermissions = data.version === undefined ? data.userRolePermissions ?? [] : [];

    const deliversNothing = releases.length === 0
        && permissions.length === 0
        && userRolePermissions.length === 0
        && ingress.length === 0
        && sidecars.length === 0
        && nodes.length === 0
        && configurationBundles.length === 0
        && migrations.length === 0
        && data.actAsUser !== true
        && data.publicApi === undefined;

    if (deliversNothing) {
        return <Text variant="body2" color="muted">{t("This app does not deliver anything.")}</Text>;
    }

    return (
        <Stack spacing={3}>
            {releases.length > 0 && (
                <Box>
                    <Text className={u.mb05} variant="subtitle2">{t("What the app says about this")}</Text>
                    <AppReleaseNotes releases={releases} images={data.releaseImages} />
                </Box>
            )}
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
            <ReviewConfigurationTree bundles={configurationBundles} changes={changes} docked={docked} />
            <ReviewMigrations migrations={migrations} />
        </Stack>
    );
}
