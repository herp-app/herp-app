import type { IMicroservice, IServiceNodeEndpoint, IServiceReviewData } from "herp-types";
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
import ServiceInstallReview from "./ServiceInstallReview";
import ServiceInstallProgress from "./ServiceInstallProgress";

const STEPS = ["Version", "Review", "Update"];

/** How long to wait for a freshly started candidate to report in before giving up on it. */
const CANDIDATE_TIMEOUT_MS = 120000;
const CANDIDATE_POLL_MS = 3000;

/**
 * What the read-only candidate endpoint answers: a waiting version, or nothing — plus whether
 * starting one would take the running service's place, which the topology decides and the operator
 * has to know before pressing the button.
 */
type PendingUpdate = {
    version?: string;
    pending?: false;
    /** What a started candidate reports, update or not — equal to the installed version means no. */
    candidateVersion?: string;
    replacesRunning?: boolean;
};

const messageOf = (e: unknown, fallback: string): string => {
    if (Axios.isAxiosError(e)) {
        return (e.response?.data as { message?: string })?.message ?? e.message;
    }
    return e instanceof Error ? e.message : fallback;
};

/**
 * Multi-step update flow for an installed service: find the version → review what it brings →
 * apply it.
 *
 * Finding it is a step of its own because a newer version does not simply appear. Either the running
 * container already reports one — an image swapped outside herp, or a development service restarted
 * with new code — or the core has to pull the service's image and start it as a candidate next to
 * the running one, which is the only way to ask a version what it delivers before committing to it.
 *
 * The review and execute steps are the installation's, unchanged: an update applies the same kinds
 * of thing an installation does, so showing it differently would only invite the operator to read it
 * less carefully.
 */
export default function ServiceUpdateWizard({ serviceId, service, onUpdated }: { serviceId: string; service: IMicroservice; onUpdated?: () => void }) {
    const t = useT();
    const [open, setOpen] = useState(false);
    const [step, setStep] = useState(0);
    const [updating, setUpdating] = useState(false);
    const [updated, setUpdated] = useState<string>();
    const [error, setError] = useState<string>();
    const [looking, setLooking] = useState(false);

    // Read-only, so it may run while the dialog is open without arming anything. Polled only while
    // a candidate is being waited for — the rest of the time one answer is enough.
    const { data: pending, refetch: refetchPending } = useQuery<PendingUpdate>(
        [`/services/${serviceId}/update/candidate`],
        { enabled: open, refetchInterval: looking ? CANDIDATE_POLL_MS : false, refetchOnWindowFocus: false, retry: false },
    );
    const pendingVersion = pending?.version;

    // The review GET asks the candidate for its manifest and records the operator's consent to it,
    // so it must not run before the operator has asked to see the update.
    const { data: updateData, isFetching, isError } = useConfiguration<IServiceReviewData>(
        open && step >= 1 && pendingVersion ? `/services/${serviceId}/update` : undefined,
    );

    const nodes = (service.endpoints ?? [])
        .map((endpoint) => endpoint.node)
        .filter((node): node is IServiceNodeEndpoint => node !== undefined);

    // Waiting for a container to start and register has no completion event to subscribe to, so the
    // poll gives up on its own rather than spinning until the page is closed. The timer is armed by
    // the wait beginning and disarmed by anything that ends it — the version arriving, the dialog
    // closing — which is the same thing that stops the polling.
    useEffect(() => {
        if (!looking) {
            return;
        }
        if (pendingVersion || pending?.candidateVersion) {
            setLooking(false);
            return;
        }
        const timer = setTimeout(() => {
            setLooking(false);
            setError(t("The new version did not report in. Check the service's container logs."));
        }, CANDIDATE_TIMEOUT_MS);
        return () => clearTimeout(timer);
    }, [looking, pendingVersion, pending?.candidateVersion, t]);

    const close = () => {
        const wasUpdated = updated !== undefined;
        setOpen(false);
        setStep(0);
        setUpdating(false);
        setUpdated(undefined);
        setError(undefined);
        setLooking(false);
        if (wasUpdated) {
            onUpdated?.();
        }
    };

    // The review is cached by its path alone and never goes stale on its own, so anything that
    // changes which version is pending has to drop it — otherwise the operator would be shown, and
    // asked to approve, what a different version said.
    const forgetReview = useCallback(
        () => queryClient.removeQueries([`/services/${serviceId}/update`]),
        [serviceId],
    );

    // Opening the dialog is the one moment that is always reached, whichever way a version became
    // pending — including the ones that offer neither of the buttons below. Dropping it here also
    // guarantees the GET runs again and re-arms the consent the apply step verifies.
    useEffect(() => {
        if (open) {
            forgetReview();
        }
    }, [open, forgetReview]);

    const lookForUpdate = async () => {
        setError(undefined);
        setLooking(true);
        forgetReview();
        try {
            await Axios.post(`${Config.backend_uri}/services/${serviceId}/update/candidate`);
            await refetchPending();
        } catch (e) {
            setLooking(false);
            setError(messageOf(e, "Could not start the new version"));
        }
    };

    const discardCandidate = async () => {
        setError(undefined);
        forgetReview();
        try {
            await Axios.delete(`${Config.backend_uri}/services/${serviceId}/update/candidate`);
            await refetchPending();
        } catch (e) {
            setError(messageOf(e, "Could not stop the new version"));
        }
    };

    const execute = async () => {
        setStep(2);
        setUpdating(true);
        setError(undefined);
        try {
            const response = await Axios.post<{ updated: boolean; version: string }>(`${Config.backend_uri}/services/${serviceId}/update`);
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

            <Modal open={open} label={t("Update service")} size="md" onClose={close} showApply={false}>
                <Box sx={{ p: 2 }}>
                    <Stepper activeStep={step} sx={{ mb: 3 }}>
                        {STEPS.map((label) => <Step key={label}><StepLabel>{t(label)}</StepLabel></Step>)}
                    </Stepper>

                    {step === 0 && (
                        <Stack spacing={2}>
                            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                                <Typography variant="body2" color="text.secondary">{t("Installed")}</Typography>
                                <Chip size="small" variant="outlined" label={service.installedVersion ?? service.version} />
                                {pendingVersion && (
                                    <>
                                        <Typography variant="body2" color="text.secondary">→</Typography>
                                        <Chip size="small" color="primary" label={pendingVersion} />
                                    </>
                                )}
                            </Box>

                            {!pendingVersion && !looking && pending?.candidateVersion && (
                                <Alert severity="success">
                                    {t("The image is the version you already have — there is nothing to update.")}
                                </Alert>
                            )}

                            {!pendingVersion && !looking && !pending?.candidateVersion && (
                                <Typography variant="body2" color="text.secondary">
                                    {service.managed
                                        ? t("No newer version is waiting. Pulling the service's image starts the version it currently points at, so it can be inspected before anything is applied.")
                                        : t("No newer version is waiting. This service is not run by herp — it reports a new version once it has been restarted with new code.")}
                                </Typography>
                            )}

                            {/* Not a detail to bury: in this setup the new version takes the running
                                container's place while it is being reviewed, so the service runs new
                                code on the old configuration until the update is applied. */}
                            {service.managed && !pendingVersion && pending?.replacesRunning && (
                                <Alert severity="info">
                                    {t("This installation has no room to run both versions at once — the new one replaces the running container while you review it.")}
                                </Alert>
                            )}

                            {looking && (
                                <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
                                    <CircularProgress size={20} />
                                    <Typography variant="body2" color="text.secondary">
                                        {t("Starting the new version and waiting for it to report in…")}
                                    </Typography>
                                </Box>
                            )}

                            {error && <Alert severity="error">{error}</Alert>}

                            <Box sx={{ display: "flex", justifyContent: "space-between", gap: 1 }}>
                                <Box sx={{ display: "flex", gap: 1 }}>
                                    {service.managed && !pendingVersion && (
                                        <LoadingButton loading={looking} onClick={lookForUpdate}>
                                            {t("Look for a new version")}
                                        </LoadingButton>
                                    )}
                                    {/* Nothing to discard when the candidate *is* the running
                                        service — taking it down would be an outage, not a retreat. */}
                                    {pendingVersion && !pending?.replacesRunning && (
                                        <Button onClick={discardCandidate}>{t("Discard")}</Button>
                                    )}
                                </Box>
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
                            {!isFetching && isError && <Alert severity="warning">{t("The new version could not be asked what it delivers.")}</Alert>}
                            {!isFetching && updateData && <ServiceInstallReview data={updateData} nodes={nodes} />}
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
                            <ServiceInstallProgress serviceId={serviceId} />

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
                                    <Alert severity="success">{t("Service updated to version")} {updated}</Alert>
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
