import type { ICoreUpdateReview, ICoreUpdateStatus } from "herp-types";
import { CORE_SERVICE_HID } from "herp-types";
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
import ServiceReleaseNotes from "./ServiceReleaseNotes";
import ServiceInstallProgress from "./ServiceInstallProgress";

const STEPS = ["Version", "Review", "Update"];

/**
 * Where a running core update is, from this dialog's point of view.
 *
 * `running` is the pre-swap half (live document streams the steps). `restarting` begins when the
 * api stops answering — the swap is replacing the container this page talks to, so losing the
 * connection here is the expected signal, not an error. The outcome is read from the journal
 * once the api is back: only the NEW core can say whether the version that came up is the one
 * the run was for.
 */
type RunPhase = "idle" | "running" | "restarting" | "done" | "failed";

const messageOf = (e: unknown, fallback: string): string => {
    if (Axios.isAxiosError(e)) {
        return (e.response?.data as { message?: string })?.message ?? e.message;
    }
    return e instanceof Error ? e.message : fallback;
};

/**
 * The core's own update flow — the services' wizard shape (find → review → apply), with the one
 * difference the subject forces: the apply ends with the api restarting under this page. The
 * progress panel streams until the swap, then the dialog switches to watching `/system/update`
 * come back on the new version.
 */
export default function CoreUpdateWizard({ status, onUpdated }: { status: ICoreUpdateStatus; onUpdated?: () => void }) {
    const t = useT();
    const [open, setOpen] = useState(false);
    const [step, setStep] = useState(0);
    const [phase, setPhase] = useState<RunPhase>("idle");
    const [targetVersion, setTargetVersion] = useState<string>();
    const [runError, setRunError] = useState<string>();
    const [error, setError] = useState<string>();
    const [checking, setChecking] = useState(false);
    const [checked, setChecked] = useState(false);
    /** Fences the progress panel to the run this wizard started — not the previous one. */
    const [runSince, setRunSince] = useState<number>();

    // The card's status query is the source; while the dialog is open it may refresh freely —
    // reading it arms nothing.
    const { data: liveStatus, refetch: refetchStatus } = useQuery<ICoreUpdateStatus>(
        [`/system/update`],
        { enabled: open, refetchOnWindowFocus: false, retry: false },
    );
    const pendingVersion = (liveStatus ?? status).pending?.version;
    const installedVersion = (liveStatus ?? status).version;

    // The review GET reads the whole package and records the operator's consent to it, so it must
    // not run before the operator has asked to see the update.
    const { data: review, isFetching, isError, error: reviewError } = useConfiguration<ICoreUpdateReview>(
        open && step >= 1 && pendingVersion ? `/system/update/review` : undefined,
    );

    const forgetReview = useCallback(
        () => queryClient.removeQueries([`/system/update/review`]),
        [],
    );

    useEffect(() => {
        if (open) {
            forgetReview();
        }
    }, [open, forgetReview]);

    // The watcher across the gap: while the run is under way, ask the api how it stands. An
    // unreachable api during the run IS the swap — switch to "restarting" and keep asking; the
    // journal answers once the new core is up.
    useEffect(() => {
        if (!open || step !== 2 || (phase !== "running" && phase !== "restarting")) {
            return;
        }
        const timer = setInterval(async () => {
            try {
                const { data } = await Axios.get<ICoreUpdateStatus>(`${Config.backend_uri}/system/update`);
                if (data.run?.state === "done" && data.version === targetVersion) {
                    setPhase("done");
                } else if (data.run?.state === "failed") {
                    setRunError(data.run.error);
                    setPhase("failed");
                }
            } catch {
                setPhase("restarting");
            }
        }, 3_000);
        return () => clearInterval(timer);
    }, [open, step, phase, targetVersion]);

    const close = () => {
        const wasUpdated = phase === "done";
        setOpen(false);
        setStep(0);
        setPhase("idle");
        setTargetVersion(undefined);
        setRunError(undefined);
        setError(undefined);
        setChecking(false);
        setChecked(false);
        queryClient.invalidateQueries([`/system/update`]);
        queryClient.invalidateQueries([`/system/version`]);
        if (wasUpdated) {
            onUpdated?.();
        }
    };

    const checkForUpdate = async () => {
        setError(undefined);
        setChecking(true);
        forgetReview();
        try {
            await Axios.post(`${Config.backend_uri}/system/update/check`);
            await refetchStatus();
            setChecked(true);
        } catch (e) {
            setError(messageOf(e, "Could not fetch the core image"));
        } finally {
            setChecking(false);
        }
    };

    const execute = async () => {
        setStep(2);
        setPhase("running");
        setRunSince(Date.now());
        setTargetVersion(pendingVersion);
        setError(undefined);
        setRunError(undefined);
        try {
            await Axios.post<{ updating: boolean; version: string }>(`${Config.backend_uri}/system/update`);
        } catch (e) {
            setRunError(messageOf(e, "Update failed"));
            setPhase("failed");
        }
    };

    const running = phase === "running" || phase === "restarting";

    return (
        <>
            <Button
                size="small"
                variant={status.pending ? "contained" : "text"}
                color={status.pending ? "warning" : "primary"}
                startIcon={<UpgradeIcon />}
                onClick={() => setOpen(true)}
            >
                {t("Update")}
            </Button>

            {/* No backdrop close; while the run is under way the dialog is the watcher of a
                process that spans the api's own restart — it must not be closable. */}
            <Modal open={open} label={t("Update herp")} size="md" onClose={close} closeOnBackdrop={false} canClose={() => !running} showApply={false}>
                <Box sx={{ p: 2 }}>
                    <Stepper activeStep={step} sx={{ mb: 3 }}>
                        {STEPS.map((label) => <Step key={label}><StepLabel>{t(label)}</StepLabel></Step>)}
                    </Stepper>

                    {step === 0 && (
                        <Stack spacing={2}>
                            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                                <Typography variant="body2" color="text.secondary">{t("Installed")}</Typography>
                                <Chip size="small" variant="outlined" label={installedVersion ?? "?"} />
                                {pendingVersion && (
                                    <>
                                        <Typography variant="body2" color="text.secondary">→</Typography>
                                        <Chip size="small" color="primary" label={pendingVersion} />
                                    </>
                                )}
                            </Box>

                            {!pendingVersion && checked && (
                                <Alert severity="success">
                                    {t("The image is the version you already have — there is nothing to update.")}
                                </Alert>
                            )}

                            {!pendingVersion && !checked && (
                                <Typography variant="body2" color="text.secondary">
                                    {t("No newer version is waiting. Checking fetches the followed core image and reads what it says it is — nothing of it runs until you apply the update.")}
                                </Typography>
                            )}

                            {error && <Alert severity="error">{error}</Alert>}

                            <Box sx={{ display: "flex", justifyContent: "space-between", gap: 1 }}>
                                <LoadingButton loading={checking} onClick={checkForUpdate}>
                                    {t("Check for a new version")}
                                </LoadingButton>
                                <Button variant="contained" disabled={!pendingVersion} onClick={() => setStep(1)}>
                                    {t("Next")}
                                </Button>
                            </Box>
                        </Stack>
                    )}

                    {step === 1 && (
                        <Stack spacing={2}>
                            <Alert severity="warning">
                                {t("A core update cannot be undone. Migrations only run forwards — run a backup first; it is the way back.")}
                            </Alert>
                            {isFetching && <Box sx={{ display: "flex", justifyContent: "center", py: 3 }}><CircularProgress /></Box>}
                            {!isFetching && isError && (
                                <Alert severity="warning">
                                    {t("The new version could not be read.")} {messageOf(reviewError, "")}
                                </Alert>
                            )}
                            {!isFetching && review && (
                                <>
                                    {review.releaseNotes.length > 0 && <ServiceReleaseNotes releases={review.releaseNotes} />}
                                    <Typography variant="subtitle2">{t("Migrations this update will run")}</Typography>
                                    {review.migrations.length === 0 && (
                                        <Typography variant="body2" color="text.secondary">
                                            {t("No data migrations in this jump.")}
                                        </Typography>
                                    )}
                                    {review.migrations.map((migration) => (
                                        <Box key={`${migration.version}-${migration.label}`} sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                                            <Chip size="small" variant="outlined" label={migration.version} />
                                            <Typography variant="body2">{migration.label}</Typography>
                                            <Typography variant="caption" color="text.secondary">
                                                {migration.operations.length} {t("operations")}
                                            </Typography>
                                        </Box>
                                    ))}
                                </>
                            )}
                            <Box sx={{ display: "flex", justifyContent: "space-between", gap: 1 }}>
                                <Button onClick={() => setStep(0)}>{t("Back")}</Button>
                                <LoadingButton variant="contained" disabled={!review || isFetching} onClick={execute}>
                                    {t("Run update")}
                                </LoadingButton>
                            </Box>
                        </Stack>
                    )}

                    {step === 2 && (
                        <Stack spacing={2}>
                            {/* Streams the pre-swap half; the document dies with the old core, and
                                that is expected — the alerts below carry the rest. */}
                            <ServiceInstallProgress serviceId={CORE_SERVICE_HID} since={runSince} />

                            {phase === "restarting" && (
                                <Alert severity="info" icon={<CircularProgress size={18} />}>
                                    {t("herp is restarting — the page reconnects as soon as the new version answers.")}
                                </Alert>
                            )}

                            {phase === "failed" && (
                                <>
                                    <Alert severity="error">{runError ?? t("Update failed")}</Alert>
                                    <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 1 }}>
                                        <Button onClick={() => setStep(1)}>{t("Back")}</Button>
                                        <Button onClick={close}>{t("Close")}</Button>
                                    </Box>
                                </>
                            )}

                            {phase === "done" && (
                                <>
                                    <Alert severity="success">
                                        {t("herp was updated to version")} {targetVersion}. {t("Reload the page to load the new interface.")}
                                    </Alert>
                                    <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 1 }}>
                                        <Button onClick={close}>{t("Close")}</Button>
                                        <Button variant="contained" onClick={() => window.location.reload()}>
                                            {t("Reload")}
                                        </Button>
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
