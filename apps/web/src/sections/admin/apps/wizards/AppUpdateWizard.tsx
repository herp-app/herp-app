import type { IApp, IAppReviewData } from "herp-types";
import { Alert } from "herp-ui";
import { useState } from "react";
import Axios from "axios";
import { useQuery } from "@tanstack/react-query";
import { Box, Button, Stack } from "@mui/material";
import UpgradeIcon from "@mui/icons-material/Upgrade";
import Config from "../../../../Config";
import useConfiguration from "../../../../utils/useConfiguration";
import { useT } from "../../../../components/translation/Translation";
import { messageOf } from "../shared/appErrors";
import AppInstallReview from "./AppInstallReview";
import AppInstallProgress from "./AppInstallProgress";
import UpdateReviewStep from "./UpdateReviewStep";
import UpdateVersionStep from "./UpdateVersionStep";
import WizardRunFailed from "./WizardRunFailed";
import WizardShell from "./WizardShell";
import { workflowNodesOf } from "./appWorkflowNodes";
import useUpdateCheck from "./useUpdateCheck";

/**
 * @file The update wizard of an app: find the waiting version, review what it brings and run the
 * update. The review gets the stored choice of optional sidecars for an app herp runs, because the
 * update keeps that choice.
 */

const STEPS = ["Version", "Review", "Update"];

/** What the read-only update endpoint answers: a waiting version, or nothing. */
type PendingUpdate = {
    version?: string;
    pending?: false;
};

/**
 * The update flow of an installed app in three steps: find the version, review what it brings,
 * run the update.
 *
 * Finding the version is a step of its own, because a newer version does not show up by itself.
 * For an app herp runs, the check fetches the image and reads its package. Nothing of it runs.
 * An app herp does not run reports its version itself, once it was restarted with new code.
 *
 * The review and the run are the same as in the install wizard, because an update applies the
 * same kinds of things as an install.
 */
export default function AppUpdateWizard({ appId, app, onUpdated }: { appId: string; app: IApp; onUpdated?: () => void }) {
    const t = useT();
    const [open, setOpen] = useState(false);
    const [step, setStep] = useState(0);
    const [updating, setUpdating] = useState(false);
    /** The version the update ended on. */
    const [updated, setUpdated] = useState<string>();
    /** The time this wizard started its run. The progress shows only a run started after it. */
    const [runSince, setRunSince] = useState<number>();

    // It only reads, so it may run while the dialog is open.
    const { data: pending, refetch: refetchPending } = useQuery<PendingUpdate>(
        [`/apps/${appId}/update`],
        { enabled: open, refetchOnWindowFocus: false, retry: false },
    );
    const pendingVersion = pending?.version;

    const reviewPath = `/apps/${appId}/update/review`;
    // One error for the check and the run. The version step and the run step both show it.
    const { checking, checked, error, setError, check, forgetReview, reset: resetCheck } = useUpdateCheck({
        open,
        checkPath: `/apps/${appId}/update/check`,
        reviewPath,
        refetchPending,
        errorFallback: "Could not fetch the app image",
    });

    // The review GET reads the whole package, and the server stores what it answered. So it must
    // not run before the operator asked to see the update.
    const { data: updateData, isFetching, isError, error: reviewError } = useConfiguration<IAppReviewData>(
        open && step >= 1 && pendingVersion ? reviewPath : undefined,
    );

    const close = () => {
        const wasUpdated = updated !== undefined;
        setOpen(false);
        setStep(0);
        setUpdating(false);
        setUpdated(undefined);
        resetCheck();
        if (wasUpdated) {
            onUpdated?.();
        }
    };

    const execute = async () => {
        setStep(2);
        setUpdating(true);
        setRunSince(Date.now());
        setError(undefined);
        try {
            const response = await Axios.post<{ updated: boolean; version: string }>(`${Config.backend_uri}/apps/${appId}/update`);
            setUpdated(response.data.version);
            forgetReview();
        } catch (e) {
            setError(messageOf(e, "Update failed"));
        } finally {
            setUpdating(false);
        }
    };

    return (
        <WizardShell
            buttonLabel={t("Update")}
            buttonIcon={<UpgradeIcon />}
            title={t("Update app")}
            open={open}
            onOpen={() => setOpen(true)}
            onClose={close}
            locked={updating}
            steps={STEPS}
            activeStep={step}
        >
            {step === 0 && (
                <UpdateVersionStep
                    installedVersion={app.installedVersion ?? app.version}
                    pendingVersion={pendingVersion}
                    checked={checked}
                    noUpdateHint={app.managed
                        ? t("No newer version is waiting. Checking fetches the app's image and reads what it says it is — nothing of it runs until you install the update.")
                        : t("No newer version is waiting. This app is not run by herp — it reports a new version once it has been restarted with new code.")}
                    error={error}
                    checking={checking}
                    onCheck={app.managed ? check : undefined}
                    onNext={() => setStep(1)}
                />
            )}

            {step === 1 && (
                <UpdateReviewStep
                    warning={t("An update cannot be undone. Migrations only run forwards and the previous image is not kept — a backup is the way back.")}
                    loading={isFetching}
                    failed={isError}
                    failure={reviewError}
                    canRun={Boolean(updateData)}
                    onBack={() => setStep(0)}
                    onRun={execute}
                >
                    {updateData && (
                        <AppInstallReview
                            data={updateData}
                            nodes={workflowNodesOf(app)}
                            // The update keeps the stored choice (a sidecar without an entry follows its default).
                            sidecarChoice={app.managed ? (app.sidecarsEnabled ?? {}) : undefined}
                            managed={Boolean(app.managed)}
                        />
                    )}
                </UpdateReviewStep>
            )}

            {step === 2 && (
                <Stack spacing={2}>
                    {/* It stays mounted after the run. The run document keeps the finished run,
                        so the log of a failure can be read next to the error. */}
                    <AppInstallProgress appId={appId} since={runSince} />

                    {!updating && error && <WizardRunFailed message={error} onBack={() => setStep(1)} onClose={close} />}

                    {!updating && updated && (
                        <>
                            <Alert severity="success">{t("App updated to version")} {updated}</Alert>
                            <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
                                <Button variant="contained" onClick={close}>{t("Done")}</Button>
                            </Box>
                        </>
                    )}
                </Stack>
            )}
        </WizardShell>
    );
}
