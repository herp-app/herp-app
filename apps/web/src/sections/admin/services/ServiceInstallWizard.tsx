import type { IMicroservice, IServiceInstallationResponse, IServiceNodeEndpoint, IServiceReviewData } from "herp-types";
import { useState } from "react";
import Axios from "axios";
import { Alert, Box, Button, CircularProgress, Collapse, Stack, Step, StepLabel, Stepper, Typography } from "@mui/material";
import { LoadingButton } from "@mui/lab";
import InstallDesktopIcon from "@mui/icons-material/InstallDesktop";
import Config from "../../../Config";
import useConfiguration from "../../../utils/useConfiguration";
import { Modal } from "../../../app/modal/Modal";
import { useT } from "../../../components/translation/Translation";
import ServiceInstallReview from "./ServiceInstallReview";
import ServiceInstallProgress from "./ServiceInstallProgress";
import CodeView from "./ServiceCodeView";

const STEPS = ["Service", "Review", "Install"];

/**
 * Multi-step install flow for a service, launched from a header action: intro (name + description) →
 * review (what the service delivers) → execute. The execute step watches the installation happen
 * through its live document rather than showing a spinner, so a long run is legible and a failure
 * names the operation that stopped it.
 *
 * The review + execute steps are deliberately generic (they only need the install data, a POST
 * endpoint and the service id) so an update flow can reuse them.
 */
export default function ServiceInstallWizard({ serviceId, service, onInstalled }: { serviceId: string; service: IMicroservice; onInstalled?: () => void }) {
    const t = useT();
    const [open, setOpen] = useState(false);
    const [step, setStep] = useState(0);
    const [installing, setInstalling] = useState(false);
    /** Fences the progress panel to the run this wizard started — not the previous one. */
    const [runSince, setRunSince] = useState<number>();
    const [installed, setInstalled] = useState<IServiceInstallationResponse>();
    const [error, setError] = useState<string>();
    const [showCredentials, setShowCredentials] = useState(false);

    // GET the install info once the user reaches the review step — this also arms the server-side
    // checksum that the subsequent POST verifies.
    const { data: installData, isFetching, isError } = useConfiguration<IServiceReviewData>(
        open && step >= 1 ? `/services/install/${serviceId}` : undefined,
    );

    // Workflow nodes the service offers come from its registered endpoints, not the install data.
    const nodes = (service.endpoints ?? [])
        .map((endpoint) => endpoint.node)
        .filter((node): node is IServiceNodeEndpoint => node !== undefined);

    const close = () => {
        const wasInstalled = installed !== undefined;
        setOpen(false);
        setStep(0);
        setInstalling(false);
        setInstalled(undefined);
        setError(undefined);
        setShowCredentials(false);
        // Refresh the manage page only on close, so a successful-install message isn't unmounted the
        // moment `installed` flips true.
        if (wasInstalled) {
            onInstalled?.();
        }
    };

    const execute = async () => {
        setStep(2);
        setInstalling(true);
        setRunSince(Date.now());
        setError(undefined);
        try {
            const response = await Axios.post<IServiceInstallationResponse>(`${Config.backend_uri}/services/install/${serviceId}`);
            setInstalled(response.data);
        } catch (e) {
            const message = Axios.isAxiosError(e)
                ? (e.response?.data as { message?: string })?.message ?? e.message
                : e instanceof Error ? e.message : "Installation failed";
            setError(message);
        } finally {
            setInstalling(false);
        }
    };

    return (
        <>
            <Button size="small" startIcon={<InstallDesktopIcon />} onClick={() => setOpen(true)}>
                {t("Install")}
            </Button>

            {/* Same discipline as the update wizard: no backdrop close, and while the installation
                runs no close at all — the dialog is the window onto the running process. */}
            <Modal open={open} label={t("Install service")} size="md" onClose={close} closeOnBackdrop={false} canClose={() => !installing} showApply={false}>
                <Box sx={{ p: 2 }}>
                    <Stepper activeStep={step} sx={{ mb: 3 }}>
                        {STEPS.map((label) => <Step key={label}><StepLabel>{t(label)}</StepLabel></Step>)}
                    </Stepper>

                    {step === 0 && (
                        <Stack spacing={2}>
                            <Typography variant="h6">{service.label}</Typography>
                            {service.description && <Typography variant="body2" color="text.secondary">{service.description}</Typography>}
                            <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
                                <Button variant="contained" onClick={() => setStep(1)}>{t("Next")}</Button>
                            </Box>
                        </Stack>
                    )}

                    {step === 1 && (
                        <Stack spacing={2}>
                            {isFetching && <Box sx={{ display: "flex", justifyContent: "center", py: 3 }}><CircularProgress /></Box>}
                            {!isFetching && isError && <Alert severity="warning">{t("Installation not possible due to server is not reachable.")}</Alert>}
                            {!isFetching && installData && <ServiceInstallReview data={installData} nodes={nodes} />}
                            <Box sx={{ display: "flex", justifyContent: "space-between", gap: 1 }}>
                                <Button onClick={() => setStep(0)}>{t("Back")}</Button>
                                <LoadingButton variant="contained" disabled={!installData || isFetching} onClick={execute}>
                                    {t("Run installation")}
                                </LoadingButton>
                            </Box>
                        </Stack>
                    )}

                    {step === 2 && (
                        <Stack spacing={2}>
                            {/* Stays mounted after the run: the document keeps the finished run, so
                                the log explaining a failure remains readable next to the error. */}
                            <ServiceInstallProgress serviceId={serviceId} since={runSince} />

                            {!installing && error && (
                                <>
                                    <Alert severity="error">{error}</Alert>
                                    <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 1 }}>
                                        <Button onClick={() => setStep(1)}>{t("Back")}</Button>
                                        <Button onClick={close}>{t("Close")}</Button>
                                    </Box>
                                </>
                            )}

                            {!installing && installed && (
                                <>
                                    <Alert severity="success">{t("Service installed successfully.")}</Alert>
                                    <Box>
                                        <Button size="small" onClick={() => setShowCredentials((value) => !value)}>
                                            {t("Show connection credentials")}
                                        </Button>
                                        <Collapse in={showCredentials}>
                                            <Typography variant="caption" color="text.secondary">
                                                {t("Note these now — they are not shown again.")}
                                            </Typography>
                                            <CodeView>{JSON.stringify(installed, undefined, 4)}</CodeView>
                                        </Collapse>
                                    </Box>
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
