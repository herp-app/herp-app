import type { IApp, IMarketplaceEntry } from "herp-types";
import { localizedText } from "herp-types";
import { Alert, Button, Icon, Link, StatusChip, Text } from "herp-ui";
import { useCallback, useEffect, useState } from "react";
import { useAtomValue } from "jotai";
import Axios from "axios";
import Config from "../../../../Config";
import { Modal } from "../../../../app/modal/Modal";
import { useT } from "../../../../components/translation/Translation";
import { userAtom } from "../../../../components/user/UserContext";
import { useMarketplace } from "../shared/useMarketplace";
import { messageOf } from "../shared/appErrors";
import ProvisioningProgress from "./ProvisioningProgress";
import { useManagedProvisioning } from "./useManagedProvisioning";
import AppInstallWizard from "../wizards/AppInstallWizard";
import AppAddManagedDialog from "./AppAddManagedDialog";
import styles from "./AppMarketplace.module.css";

/**
 * @file The marketplace: the apps herp.app offers, each with its icon and title in the user's
 * language. Install on a new app adds it from its image (the same provisioning as a manual add) and
 * opens the install wizard as soon as the app has registered. Install on an app that was added but
 * not installed opens the wizard at once.
 *
 * Two variants. `full` is the marketplace page: every app with its description, installed apps
 * marked, a reason when herp.app does not answer, and a dashed card at the end that adds an app by
 * hand from its image. `recommendations` sits above the app list: only the apps that are not
 * installed, in smaller cards with a shortened description, and nothing at all when every app is
 * installed or herp.app does not answer. The catalog comes from the core, which reads it from
 * herp.app. Installing needs a container runtime: without one the page shows the apps without
 * install and says why, and the recommendations are left out.
 */

/** Where the installation guide says how herp gets a container runtime for its apps. */
const INSTALL_GUIDE_URL = "https://herp.app/docs/install";


export type AppMarketplaceVariant = "full" | "recommendations";

export default function AppMarketplace({ onChanged, variant = "full" }: {
    /** Called when an app was added or installed, so the host loads its list again. */
    onChanged?: () => void;
    variant?: AppMarketplaceVariant;
}) {
    const t = useT();
    const language = useAtomValue(userAtom).language;
    const full = variant === "full";
    const { data, error, isLoading, refetch } = useMarketplace();
    const provisioning = useManagedProvisioning();
    /** The app that is being added; its progress dialog is open while this is set. */
    const [adding, setAdding] = useState<IMarketplaceEntry>();
    /** The app whose install wizard is open. */
    const [wizard, setWizard] = useState<{ appId: string; app: IApp }>();
    const [wizardError, setWizardError] = useState<string>();
    const [manualOpen, setManualOpen] = useState(false);

    const openWizard = useCallback(async (appId: string) => {
        setWizardError(undefined);
        try {
            const { data: app } = await Axios.get<IApp>(`${Config.backend_uri}/apps/${appId}`);
            setWizard({ appId, app });
        } catch (e) {
            setWizardError(messageOf(e, "Could not load the app"));
        }
    }, []);

    const install = async (entry: IMarketplaceEntry) => {
        if (entry.appId) {
            await openWizard(entry.appId);
            return;
        }
        setAdding(entry);
        await provisioning.start(entry.image);
    };

    // The app has registered: the add is done, and the installation goes on in the wizard.
    const registeredAppId = provisioning.overall === "registered" ? provisioning.provisioning?.appId : undefined;
    const { reset } = provisioning;
    useEffect(() => {
        if (!registeredAppId) {
            return;
        }
        setAdding(undefined);
        reset();
        onChanged?.();
        void refetch();
        void openWizard(registeredAppId);
    }, [registeredAppId, reset, onChanged, refetch, openWizard]);

    const closeAdding = () => {
        setAdding(undefined);
        provisioning.reset();
    };

    const wizardClosed = useCallback((open: boolean) => {
        if (!open) {
            setWizard(undefined);
        }
    }, []);

    const changed = useCallback(() => {
        onChanged?.();
        void refetch();
    }, [onChanged, refetch]);

    const entries = data?.data ?? [];
    // Without a container runtime this herp cannot pull an app's image and run it.
    const canInstall = data?.canInstall === true;
    const shown = full ? entries : entries.filter((entry) => !entry.installed);
    // The wizard and the add dialog stay mounted while they are open, even when the installation
    // just took the last recommendation away.
    const busy = wizard !== undefined || adding !== undefined;

    if (error && !busy) {
        return full ? <Alert severity="warning">{messageOf(error, "The marketplace is not reachable")}</Alert> : null;
    }
    if (isLoading) {
        return full ? <Text variant="body2" color="muted">{t("Loading the marketplace…")}</Text> : null;
    }
    if (!full && (shown.length === 0 || !canInstall) && !busy) {
        return null;
    }

    return (
        <div className={full ? undefined : styles.recommendations}>
            {!full && <Text variant="caption" color="muted" component="h2" className={styles.heading}>{t("From the marketplace")}</Text>}
            {full && !canInstall && (
                <Alert severity="info" className={styles.error}>
                    {t("This herp cannot run apps itself, so it cannot install apps from the marketplace. Set up a container runtime as the installation guide describes.")}
                    {" "}
                    <Link href={INSTALL_GUIDE_URL} target="_blank" rel="noreferrer">{t("Open the installation guide")}</Link>
                </Alert>
            )}
            {wizardError && <Alert severity="error" className={styles.error}>{wizardError}</Alert>}
            <div className={full ? styles.grid : styles.compactGrid}>
                {shown.map((entry) => (
                    <article key={entry.id} className={full ? styles.card : styles.compactCard}>
                        <div className={styles.head}>
                            <img className={full ? styles.icon : styles.compactIcon} src={entry.icon} alt="" />
                            <Text variant="subtitle2" component="h3" className={styles.title}>{localizedText(entry.title, language)}</Text>
                        </div>
                        <Text variant="body2" color="muted" className={full ? styles.description : styles.compactDescription}>
                            {localizedText(entry.description, language)}
                        </Text>
                        <div className={styles.actions}>
                            {entry.installed
                                ? <StatusChip label={t("Installed")} color="success" />
                                : canInstall && (
                                    <Button
                                        size="small"
                                        variant={full ? "outlined" : "text"}
                                        startIcon={<Icon name="download" size="md" />}
                                        disabled={adding !== undefined}
                                        onClick={() => void install(entry)}
                                    >
                                        {t("Install")}
                                    </Button>
                                )}
                        </div>
                    </article>
                ))}
                {full && (
                    <button type="button" className={styles.manualCard} disabled={!canInstall} onClick={() => setManualOpen(true)}>
                        <Icon name="add" size="lg" />
                        <Text variant="subtitle2" component="span">{t("Add app manually")}</Text>
                        <Text variant="caption" color="muted" component="span">{t("From an image path, e.g. ghcr.io/acme/shipping:1.0.0")}</Text>
                    </button>
                )}
            </div>

            <Modal
                open={adding !== undefined}
                label={adding ? `${t("Add app")}: ${localizedText(adding.title, language)}` : t("Add app")}
                size="lg"
                onClose={closeAdding}
                showApply={false}
            >
                <div className={styles.dialog}>
                    {provisioning.error && <Alert severity="error" className={styles.error}>{provisioning.error}</Alert>}
                    <ProvisioningProgress provisioning={provisioning.provisioning} />
                    <div className={styles.dialogActions}>
                        {provisioning.overall === "failed" && (
                            <Button color="warning" disabled={provisioning.removing} onClick={provisioning.discard}>{t("Discard")}</Button>
                        )}
                        <Button onClick={closeAdding}>{t("Close")}</Button>
                    </div>
                </div>
            </Modal>

            {full && <AppAddManagedDialog open={manualOpen} onClose={() => setManualOpen(false)} onAdded={changed} />}

            {wizard && (
                <AppInstallWizard
                    key={wizard.appId}
                    appId={wizard.appId}
                    app={wizard.app}
                    autoOpen
                    onOpenChange={wizardClosed}
                    onInstalled={changed}
                />
            )}
        </div>
    );
}
