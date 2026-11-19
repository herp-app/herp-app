import type { ICoreUpdateReview, ICoreUpdateStatus } from "herp-types";
import { Alert, CircularProgress } from "herp-ui";
import { CORE_APP_HID } from "herp-types";
import { useEffect, useState } from "react";
import Axios from "axios";
import { useQuery } from "@tanstack/react-query";
import { Box, Button, Chip, Stack, Typography } from "@mui/material";
import UpgradeIcon from "@mui/icons-material/Upgrade";
import Config from "../../../../Config";
import useConfiguration from "../../../../utils/useConfiguration";
import { queryClient } from "../../../../utils/queryClient";
import { useT } from "../../../../components/translation/Translation";
import AppReleaseNotes from "../shared/AppReleaseNotes";
import { messageOf } from "../shared/appErrors";
import { CORE_UPDATE_POLL_INTERVAL } from "../shared/appQueries";
import AppInstallProgress from "./AppInstallProgress";
import UpdateReviewStep from "./UpdateReviewStep";
import UpdateVersionStep from "./UpdateVersionStep";
import WizardRunFailed from "./WizardRunFailed";
import WizardShell from "./WizardShell";
import useUpdateCheck from "./useUpdateCheck";

/**
 * @file The update wizard of the herp core itself: find the waiting version, review it and run the
 * update. It has the same steps as the update wizard of an app, but the api restarts at the end, so
 * the dialog waits until the new core answers.
 */

const STEPS = ["Version", "Review", "Update"];
const STATUS_PATH = "/system/update";
const REVIEW_PATH = "/system/update/review";

/**
 * Where a core update run is, as this dialog sees it.
 *
 * `running` is the first half, before the container is replaced. The progress shows its steps.
 * `restarting` starts when the api stops answering. The update replaces the container this page
 * talks to, so a lost connection is expected here and is no error. The result is read from the
 * journal once the api is back. Only the new core can say whether the version that came up is the
 * one the run was for.
 */
type RunPhase = "idle" | "running" | "restarting" | "done" | "failed";

/**
 * The update flow of the core, in the same three steps as the update wizard of an app. The one
 * difference: the run ends with a restart of the api. The progress shows the run until then, and
 * after that the dialog asks `/system/update` until the new version answers.
 */
export default function CoreUpdateWizard({ status, onUpdated }: { status: ICoreUpdateStatus; onUpdated?: () => void }) {
    const t = useT();
    const [open, setOpen] = useState(false);
    const [step, setStep] = useState(0);
    const [phase, setPhase] = useState<RunPhase>("idle");
    /** The version the run is for. */
    const [targetVersion, setTargetVersion] = useState<string>();
    const [runError, setRunError] = useState<string>();
    /** The time this wizard started its run. The progress shows only a run started after it. */
    const [runSince, setRunSince] = useState<number>();

    // The same status query as the card reads. It only reads, so it may refresh while the
    // dialog is open.
    const { data: liveStatus, refetch: refetchStatus } = useQuery<ICoreUpdateStatus>(
        [STATUS_PATH],
        { enabled: open, refetchOnWindowFocus: false, retry: false },
    );
    const pendingVersion = (liveStatus ?? status).pending?.version;
    const installedVersion = (liveStatus ?? status).version;

    const { checking, checked, error, setError, check, reset: resetCheck } = useUpdateCheck({
        open,
        checkPath: "/system/update/check",
        reviewPath: REVIEW_PATH,
        refetchPending: refetchStatus,
        errorFallback: "Could not fetch the core image",
    });

    // The review GET reads the whole package, and the server stores what it answered. So it must
    // not run before the operator asked to see the update.
    const { data: review, isFetching, isError, error: reviewError } = useConfiguration<ICoreUpdateReview>(
        open && step >= 1 && pendingVersion ? REVIEW_PATH : undefined,
    );

    // While the run is on its way, the dialog asks the api how it stands. An api that does not
    // answer during the run is the restart, so the phase goes to "restarting" and the dialog
    // keeps asking. The journal answers once the new core is up.
    useEffect(() => {
        if (!open || step !== 2 || (phase !== "running" && phase !== "restarting")) {
            return;
        }
        const timer = setInterval(async () => {
            try {
                const { data } = await Axios.get<ICoreUpdateStatus>(`${Config.backend_uri}${STATUS_PATH}`);
                if (data.run?.state === "done" && data.version === targetVersion) {
                    setPhase("done");
                } else if (data.run?.state === "failed") {
                    setRunError(data.run.error);
                    setPhase("failed");
                }
            } catch {
                setPhase("restarting");
            }
        }, CORE_UPDATE_POLL_INTERVAL);
        return () => clearInterval(timer);
    }, [open, step, phase, targetVersion]);

    const close = () => {
        const wasUpdated = phase === "done";
        setOpen(false);
        setStep(0);
        setPhase("idle");
        setTargetVersion(undefined);
        setRunError(undefined);
        resetCheck();
        queryClient.invalidateQueries([STATUS_PATH]);
        queryClient.invalidateQueries([`/system/version`]);
        if (wasUpdated) {
            onUpdated?.();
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
            await Axios.post<{ updating: boolean; version: string }>(`${Config.backend_uri}${STATUS_PATH}`);
        } catch (e) {
            setRunError(messageOf(e, "Update failed"));
            setPhase("failed");
        }
    };

    const running = phase === "running" || phase === "restarting";

    return (
        <WizardShell
            buttonLabel={t("Update")}
            buttonIcon={<UpgradeIcon />}
            buttonProps={{ variant: status.pending ? "contained" : "text", color: status.pending ? "warning" : "primary" }}
            title={t("Update herp")}
            open={open}
            onOpen={() => setOpen(true)}
            onClose={close}
            locked={running}
            steps={STEPS}
            activeStep={step}
        >
            {step === 0 && (
                <UpdateVersionStep
                    installedVersion={installedVersion ?? "?"}
                    pendingVersion={pendingVersion}
                    checked={checked}
                    noUpdateHint={t("No newer version is waiting. Checking fetches the followed core image and reads what it says it is — nothing of it runs until you apply the update.")}
                    error={error}
                    checking={checking}
                    onCheck={check}
                    onNext={() => setStep(1)}
                />
            )}

            {step === 1 && (
                <UpdateReviewStep
                    warning={t("A core update cannot be undone. Migrations only run forwards — run a backup first; it is the way back.")}
                    loading={isFetching}
                    failed={isError}
                    failure={reviewError}
                    canRun={Boolean(review)}
                    onBack={() => setStep(0)}
                    onRun={execute}
                >
                    {review && (
                        <>
                            {review.releaseNotes.length > 0 && <AppReleaseNotes releases={review.releaseNotes} />}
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
                </UpdateReviewStep>
            )}

            {step === 2 && (
                <Stack spacing={2}>
                    {/* It shows the first half of the run. The run document ends with the old
                        core, which is expected. The alerts below say the rest. */}
                    <AppInstallProgress appId={CORE_APP_HID} since={runSince} />

                    {phase === "restarting" && (
                        <Alert severity="info" icon={<CircularProgress size={18} />}>
                            {t("herp is restarting — the page reconnects as soon as the new version answers.")}
                        </Alert>
                    )}

                    {phase === "failed" && (
                        <WizardRunFailed message={runError ?? t("Update failed")} onBack={() => setStep(1)} onClose={close} />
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
        </WizardShell>
    );
}
