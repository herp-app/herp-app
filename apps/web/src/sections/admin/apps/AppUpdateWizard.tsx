import type { IApp, IAppNodeEndpoint, IAppReviewData } from "herp-types";
import { useCallback, useEffect, useState } from "react";
import Axios from "axios";
import { useQuery } from "@tanstack/react-query";
import { Alert, Box, Button, Chip, CircularProgress, Stack, Step, StepLabel, Stepper, Typography } from "@mui/material";
import { LoadingButton } from "@mui/lab";
import UpgradeIcon from "@mui/icons-material/Upgrade";
import Config from "../../../Config";
import useConfiguration from "../../../utils/useConfiguration";
import { queryClient } from "../../../Initializer";
import { Modal } from "../../../app/modal/Modal";
import { useT } from "../../../components/translation/Translation";
import AppInstallReview from "./AppInstallReview";
import AppInstallProgress from "./AppInstallProgress";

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

const messageOf = (e: unknown, fallback: string): string => {
    if (Axios.isAxiosError(e)) {
        return (e.response?.data as { message?: string })?.message ?? e.message;
    }
    return e instanceof Error ? e.message : fallback;
};

/**
 * Multi-step update flow for an installed app: find the version → review what it brings →
 * apply it.
 *
 * Finding it is a step of its own because a newer version does not simply appear. For an app herp
 * runs, checking means fetching its image and reading what the new package says it is — nothing of
 * it executes, so the question costs nothing and commits to nothing. An app herp does not run
 * reports its version itself, once it has been restarted with new code.
 *
 * The review and execute steps are the installation's, unchanged: an update applies the same kinds
 * of thing an installation does, so showing it differently would only invite the operator to read it
 * less carefully.
 */
export default function AppUpdateWizard({ appId, app, onUpdated }: { appId: string; app: IApp; onUpdated?: () => void }) {
    const t = useT();
    const [open, setOpen] = useState(false);
    const [step, setStep] = useState(0);
    const [updating, setUpdating] = useState(false);
    const [updated, setUpdated] = useState<string>();
    const [error, setError] = useState<string>();
    const [checking, setChecking] = useState(false);
    const [checked, setChecked] = useState(false);
    /** Fences the progress panel to the run this wizard started — not the previous one. */
    const [runSince, setRunSince] = useState<number>();

    // Read-only, so it may run while the dialog is open without arming anything.
    const { data: pending, refetch: refetchPending } = useQuery<PendingUpdate>(
        [`/apps/${appId}/update`],
        { enabled: open, refetchOnWindowFocus: false, retry: false },
    );
    const pendingVersion = pending?.version;

    // The review GET reads the whole package and records the operator's consent to it, so it must
    // not run before the operator has asked to see the update.
    const { data: updateData, isFetching, isError, error: reviewError } = useConfiguration<IAppReviewData>(
        open && step >= 1 && pendingVersion ? `/apps/${appId}/update/review` : undefined,
    );

    const nodes = (app.endpoints ?? [])
        .map((endpoint) => endpoint.node)
        .filter((node): node is IAppNodeEndpoint => node !== undefined);

    const close = () => {
        const wasUpdated = updated !== undefined;
        setOpen(false);
        setStep(0);
        setUpdating(false);
        setUpdated(undefined);
        setError(undefined);
        setChecking(false);
        setChecked(false);
        if (wasUpdated) {
            onUpdated?.();
        }
    };

    // The review is cached by its path alone and never goes stale on its own, so anything that
    // changes which version is pending has to drop it — otherwise the operator would be shown, and
    // asked to approve, what a different version said.
    const forgetReview = useCallback(
        () => queryClient.removeQueries([`/apps/${appId}/update/review`]),
        [appId],
    );

    // Opening the dialog is the one moment that is always reached, whichever way a version became
    // pending. Dropping it here also guarantees the GET runs again and re-arms the consent the
    // apply step verifies.
    useEffect(() => {
        if (open) {
            forgetReview();
        }
    }, [open, forgetReview]);

    const checkForUpdate = async () => {
        setError(undefined);
        setChecking(true);
        forgetReview();
        try {
            await Axios.post(`${Config.backend_uri}/apps/${appId}/update/check`);
            await refetchPending();
            setChecked(true);
        } catch (e) {
            setError(messageOf(e, "Could not fetch the app image"));
        } finally {
            setChecking(false);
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
        <>
            <Button size="small" startIcon={<UpgradeIcon />} onClick={() => setOpen(true)}>
                {t("Update")}
            </Button>

            {/* No backdrop close, and while the update runs canClose vetoes X, Escape and crumbs
                too — the dialog is the window onto a process that must not lose its watcher. */}
            <Modal open={open} label={t("Update app")} size="md" onClose={close} closeOnBackdrop={false} canClose={() => !updating} showApply={false}>
                <Box sx={{ p: 2 }}>
                    <Stepper activeStep={step} sx={{ mb: 3 }}>
                        {STEPS.map((label) => <Step key={label}><StepLabel>{t(label)}</StepLabel></Step>)}
                    </Stepper>

                    {step === 0 && (
                        <Stack spacing={2}>
                            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                                <Typography variant="body2" color="text.secondary">{t("Installed")}</Typography>
                                <Chip size="small" variant="outlined" label={app.installedVersion ?? app.version} />
                                {pendingVersion && (
                                    <>
                                        <Typography variant="body2" color="text.secondary">→</Typography>
                                        <Chip size="small" color="primary" label={pendingVersion} />
                                    </>
                                )}
                            </Box>

                            {/* The common answer, and worth saying out loud: a moving tag was pulled
                                and turned out to be the build that is already installed. */}
                            {!pendingVersion && checked && (
                                <Alert severity="success">
                                    {t("The image is the version you already have — there is nothing to update.")}
                                </Alert>
                            )}

                            {!pendingVersion && !checked && (
                                <Typography variant="body2" color="text.secondary">
                                    {app.managed
                                        ? t("No newer version is waiting. Checking fetches the app's image and reads what it says it is — nothing of it runs until you install the update.")
                                        : t("No newer version is waiting. This app is not run by herp — it reports a new version once it has been restarted with new code.")}
                                </Typography>
                            )}

                            {error && <Alert severity="error">{error}</Alert>}

                            <Box sx={{ display: "flex", justifyContent: "space-between", gap: 1 }}>
                                {app.managed ? (
                                    <LoadingButton loading={checking} onClick={checkForUpdate}>
                                        {t("Check for a new version")}
                                    </LoadingButton>
                                ) : <Box />}
                                <Button variant="contained" disabled={!pendingVersion} onClick={() => setStep(1)}>
                                    {t("Next")}
                                </Button>
                            </Box>
                        </Stack>
                    )}

                    {step === 1 && (
                        <Stack spacing={2}>
                            {/* Said before the review, not after: an operator who reads this first
                                reads the rest differently. */}
                            <Alert severity="warning">
                                {t("An update cannot be undone. Migrations only run forwards and the previous image is not kept — a backup is the way back.")}
                            </Alert>
                            {isFetching && <Box sx={{ display: "flex", justifyContent: "center", py: 3 }}><CircularProgress /></Box>}
                            {/* With the server's reason: "could not be read" alone sends the
                                operator hunting through logs for what the package itself says —
                                usually a named packaging mistake the author can fix directly. */}
                            {!isFetching && isError && (
                                <Alert severity="warning">
                                    {t("The new version could not be read.")} {messageOf(reviewError, "")}
                                </Alert>
                            )}
                            {!isFetching && updateData && (
                                <AppInstallReview
                                    data={updateData}
                                    nodes={nodes}
                                    // The update keeps the stored choice (a sidecar without an entry follows its default).
                                    sidecarChoice={app.managed ? (app.sidecarsEnabled ?? {}) : undefined}
                                    managed={Boolean(app.managed)}
                                />
                            )}
                            <Box sx={{ display: "flex", justifyContent: "space-between", gap: 1 }}>
                                <Button onClick={() => setStep(0)}>{t("Back")}</Button>
                                <LoadingButton variant="contained" disabled={!updateData || isFetching} onClick={execute}>
                                    {t("Run update")}
                                </LoadingButton>
                            </Box>
                        </Stack>
                    )}

                    {step === 2 && (
                        <Stack spacing={2}>
                            {/* Stays mounted after the run: the document keeps the finished run, so
                                the log explaining a failure remains readable next to the error. */}
                            <AppInstallProgress appId={appId} since={runSince} />

                            {!updating && error && (
                                <>
                                    <Alert severity="error">{error}</Alert>
                                    <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 1 }}>
                                        <Button onClick={() => setStep(1)}>{t("Back")}</Button>
                                        <Button onClick={close}>{t("Close")}</Button>
                                    </Box>
                                </>
                            )}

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
                </Box>
            </Modal>
        </>
    );
}
