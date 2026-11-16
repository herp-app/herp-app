import type { IApp, IAppInstallationResponse, IAppNodeEndpoint, IAppReviewData } from "herp-types";
import type { FormActionRef } from "../../../components/forms/FormAction";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Axios from "axios";
import { Alert, Box, Button, CircularProgress, Collapse, Stack, Step, StepLabel, Stepper, Typography } from "@mui/material";
import { LoadingButton } from "@mui/lab";
import InstallDesktopIcon from "@mui/icons-material/InstallDesktop";
import Config from "../../../Config";
import useConfiguration from "../../../utils/useConfiguration";
import { queryClient } from "../../../utils/queryClient";
import { Modal } from "../../../app/modal/Modal";
import { useT } from "../../../components/translation/Translation";
import AppInstallReview from "./AppInstallReview";
import AppInstallProgress from "./AppInstallProgress";
import CodeView from "./AppCodeView";
import { appInstallReviewQueryKey } from "./appQueries";
import AppSidecarChoiceForm from "./AppSidecarChoiceForm";
import { optionalSidecars } from "./appSidecars";

/**
 * @file The install wizard of an app: intro, the choice of optional sidecars, review of what the app
 * delivers, and the run itself. It drops a cached review every time it opens, because the review
 * GET arms the consent the install checks. It tells its host when its dialog opens and closes, so
 * the host can keep it mounted while the dialog shows the result.
 *
 * The sidecar step is there only when herp runs the app and its package ships optional sidecars.
 * Their list comes from the review GET, so the step appears once that answer is in. The choice is
 * shown in the review and sent with the install POST, which checks it against the consented package.
 * The review is told whether herp runs the app, so it does not promise sidecars that never start.
 */

type WizardStep = "App" | "Sidecars" | "Review" | "Install";

const STEPS: Array<WizardStep> = ["App", "Review", "Install"];
const STEPS_WITH_SIDECARS: Array<WizardStep> = ["App", "Sidecars", "Review", "Install"];

/**
 * Multi-step install flow for an app, launched from a header action: intro (name + description) →
 * optional sidecars (only when there are some to choose) → review (what the app delivers) → execute. The execute step watches the installation happen
 * through its live document rather than showing a spinner, so a long run is legible and a failure
 * names the operation that stopped it.
 *
 * The review + execute steps are deliberately generic (they only need the install data, a POST
 * endpoint and the app id) so an update flow can reuse them.
 */
export default function AppInstallWizard({ appId, app, onInstalled, onOpenChange }: {
    appId: string;
    app: IApp;
    onInstalled?: () => void;
    /** Called with true when the dialog opens and with false when it closes. */
    onOpenChange?: (open: boolean) => void;
}) {
    const t = useT();
    const [open, setOpenState] = useState(false);
    const setOpen = (next: boolean) => {
        setOpenState(next);
        onOpenChange?.(next);
    };
    const [step, setStep] = useState(0);
    const [installing, setInstalling] = useState(false);
    /** Fences the progress panel to the run this wizard started — not the previous one. */
    const [runSince, setRunSince] = useState<number>();
    const [installed, setInstalled] = useState<IAppInstallationResponse>();
    const [error, setError] = useState<string>();
    const [showCredentials, setShowCredentials] = useState(false);
    /** The choice of optional sidecars, set when the operator leaves the sidecar step. */
    const [sidecarChoice, setSidecarChoice] = useState<Record<string, boolean>>();
    const sidecarFormRef = useRef<FormActionRef>(null);

    // GET the install info once the user reaches the review step — this also arms the server-side
    // checksum that the subsequent POST verifies.
    const { data: installData, isFetching, isError } = useConfiguration<IAppReviewData>(
        open && step >= 1 ? appInstallReviewQueryKey(appId)[0] : undefined,
    );

    // The review is cached by its path and never goes stale on its own. An uninstall clears the
    // consent on the server, so a review left from before would skip the GET that arms it again,
    // and the install would fail with "noPreinstallCheck". Same as `forgetReview` in the update
    // wizard: dropped every time the dialog opens.
    const forgetReview = useCallback(
        () => queryClient.removeQueries(appInstallReviewQueryKey(appId)),
        [appId],
    );
    useEffect(() => {
        if (open) {
            forgetReview();
        }
    }, [open, forgetReview]);

    // Only for an app herp runs: for any other app nothing would start the sidecars.
    const choosable = useMemo(
        () => (app.managed ? optionalSidecars(installData?.sidecars) : []),
        [app.managed, installData?.sidecars],
    );
    const steps = choosable.length ? STEPS_WITH_SIDECARS : STEPS;
    const current: WizardStep = steps[step] ?? "App";
    const goTo = (name: WizardStep) => setStep(Math.max(0, steps.indexOf(name)));

    const chooseSidecars = useCallback((choice: Record<string, boolean>) => {
        setSidecarChoice(choice);
        setStep(STEPS_WITH_SIDECARS.indexOf("Review"));
    }, []);

    // Workflow nodes the app offers come from its registered endpoints, not the install data.
    const nodes = (app.endpoints ?? [])
        .map((endpoint) => endpoint.node)
        .filter((node): node is IAppNodeEndpoint => node !== undefined);

    const close = () => {
        const wasInstalled = installed !== undefined;
        setOpen(false);
        setStep(0);
        setInstalling(false);
        setInstalled(undefined);
        setError(undefined);
        setShowCredentials(false);
        setSidecarChoice(undefined);
        // The global app:state refresh already loads the app again during the install. The host
        // keeps this wizard mounted while it is open (onOpenChange), so the success screen stays.
        // onInstalled here is only the local refetch of the host when the dialog closes.
        if (wasInstalled) {
            onInstalled?.();
        }
    };

    const execute = async () => {
        goTo("Install");
        setInstalling(true);
        setRunSince(Date.now());
        setError(undefined);
        try {
            // A body only when there is a choice to make: an app without optional sidecars installs as before.
            const body = choosable.length && sidecarChoice ? { sidecars: sidecarChoice } : undefined;
            const response = await Axios.post<IAppInstallationResponse>(`${Config.backend_uri}/apps/install/${appId}`, body);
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
            <Modal open={open} label={t("Install app")} size="md" onClose={close} closeOnBackdrop={false} canClose={() => !installing} showApply={false}>
                <Box sx={{ p: 2 }}>
                    <Stepper activeStep={step} sx={{ mb: 3 }}>
                        {steps.map((label) => <Step key={label}><StepLabel>{t(label)}</StepLabel></Step>)}
                    </Stepper>

                    {current === "App" && (
                        <Stack spacing={2}>
                            <Typography variant="h6">{app.label}</Typography>
                            {app.description && <Typography variant="body2" color="text.secondary">{app.description}</Typography>}
                            <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
                                <Button variant="contained" onClick={() => setStep(1)}>{t("Next")}</Button>
                            </Box>
                        </Stack>
                    )}

                    {current === "Sidecars" && (
                        <Stack spacing={2}>
                            <Typography variant="body2" color="text.secondary">
                                {t("This app brings optional helper containers. Choose which of them run next to the app. You can change this later on the app page.")}
                            </Typography>
                            <AppSidecarChoiceForm
                                sidecars={choosable}
                                choice={sidecarChoice}
                                actionRef={sidecarFormRef}
                                onChoice={chooseSidecars}
                            />
                            <Stack direction="row" spacing={1} justifyContent="space-between">
                                <Button onClick={() => setStep(0)}>{t("Back")}</Button>
                                <Button variant="contained" onClick={() => sidecarFormRef.current?.saved()}>{t("Next")}</Button>
                            </Stack>
                        </Stack>
                    )}

                    {current === "Review" && (
                        <Stack spacing={2}>
                            {isFetching && <Box sx={{ display: "flex", justifyContent: "center", py: 3 }}><CircularProgress /></Box>}
                            {!isFetching && isError && <Alert severity="warning">{t("Installation not possible due to server is not reachable.")}</Alert>}
                            {!isFetching && installData && <AppInstallReview data={installData} nodes={nodes} sidecarChoice={choosable.length ? sidecarChoice : undefined} managed={Boolean(app.managed)} />}
                            <Box sx={{ display: "flex", justifyContent: "space-between", gap: 1 }}>
                                <Button onClick={() => setStep(step - 1)}>{t("Back")}</Button>
                                <LoadingButton variant="contained" disabled={!installData || isFetching} onClick={execute}>
                                    {t("Run installation")}
                                </LoadingButton>
                            </Box>
                        </Stack>
                    )}

                    {current === "Install" && (
                        <Stack spacing={2}>
                            {/* Stays mounted after the run: the document keeps the finished run, so
                                the log explaining a failure remains readable next to the error. */}
                            <AppInstallProgress appId={appId} since={runSince} />

                            {!installing && error && (
                                <>
                                    <Alert severity="error">{error}</Alert>
                                    <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 1 }}>
                                        <Button onClick={() => goTo("Review")}>{t("Back")}</Button>
                                        <Button onClick={close}>{t("Close")}</Button>
                                    </Box>
                                </>
                            )}

                            {!installing && installed && (
                                <>
                                    <Alert severity="success">{t("App installed successfully.")}</Alert>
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
