import type { IApp, IAppInstallationResponse, IAppReviewData } from "herp-types";
import { Alert, Button, CircularProgress, Text } from "herp-ui";
import type { FormActionRef } from "../../../../components/forms/FormAction";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Axios from "axios";
import { Box, Collapse, Stack } from "@mui/material";
import InstallDesktopIcon from "@mui/icons-material/InstallDesktop";
import Config from "../../../../Config";
import useConfiguration from "../../../../utils/useConfiguration";
import { queryClient } from "../../../../utils/queryClient";
import { useT } from "../../../../components/translation/Translation";
import AppInstallReview from "./AppInstallReview";
import AppInstallProgress from "./AppInstallProgress";
import CodeView from "../shared/AppCodeView";
import { appInstallReviewQueryKey } from "../shared/appQueries";
import AppSidecarChoiceForm from "../shared/AppSidecarChoiceForm";
import AppUserRoleGrantForm from "../shared/AppUserRoleGrantForm";
import { optionalSidecars } from "../shared/appSidecars";
import { messageOf } from "../shared/appErrors";
import WizardRunFailed from "./WizardRunFailed";
import WizardShell from "./WizardShell";
import { workflowNodesOf } from "./appWorkflowNodes";

/**
 * @file The install wizard of an app: intro, the choice of optional sidecars, review of what the app
 * delivers (with a checkbox for the permissions it asks for the default user role), and the run
 * itself. It tells its host when its dialog opens and closes, so the host can keep it mounted while
 * the dialog shows the result.
 */

type WizardStep = "App" | "Sidecars" | "Review" | "Install";

const STEPS: Array<WizardStep> = ["App", "Review", "Install"];
const STEPS_WITH_SIDECARS: Array<WizardStep> = ["App", "Sidecars", "Review", "Install"];

/**
 * The install flow of an app, opened by a button in the header. The steps are: intro (name and
 * description), optional sidecars, review (what the app delivers) and the run.
 *
 * The sidecar step is there only when herp runs the app and its package ships optional sidecars.
 * Their list comes from the review GET, so the step appears once that answer is in. The choice is
 * shown in the review and sent with the install POST.
 *
 * The run step shows the live progress of the installation, so a failure names the operation
 * that stopped it.
 *
 * The marketplace opens it at once with `autoOpen`, without its own button.
 */
export default function AppInstallWizard({ appId, app, onInstalled, onOpenChange, autoOpen = false }: {
    appId: string;
    app: IApp;
    onInstalled?: () => void;
    /** Called with true when the dialog opens and with false when it closes. */
    onOpenChange?: (open: boolean) => void;
    /** Open at once and show no button of its own; the host unmounts the wizard when it closes. */
    autoOpen?: boolean;
}) {
    const t = useT();
    const [open, setOpenState] = useState(autoOpen);
    const setOpen = (next: boolean) => {
        setOpenState(next);
        onOpenChange?.(next);
    };
    const [step, setStep] = useState(0);
    const [installing, setInstalling] = useState(false);
    /** The time this wizard started its run. The progress shows only a run started after it. */
    const [runSince, setRunSince] = useState<number>();
    const [installed, setInstalled] = useState<IAppInstallationResponse>();
    const [error, setError] = useState<string>();
    const [showCredentials, setShowCredentials] = useState(false);
    /** The choice of optional sidecars, set when the operator leaves the sidecar step. */
    const [sidecarChoice, setSidecarChoice] = useState<Record<string, boolean>>();
    const sidecarFormRef = useRef<FormActionRef>(null);
    const userRoleGrantFormRef = useRef<FormActionRef>(null);

    // The review is read once the operator reaches the review step. The server stores what this
    // GET answered, and the install POST is checked against it.
    const { data: installData, isFetching, isError } = useConfiguration<IAppReviewData>(
        open && step >= 1 ? appInstallReviewQueryKey(appId)[0] : undefined,
    );

    // The review is cached by its path and never goes stale on its own. An uninstall clears the
    // stored review on the server. A cached review would skip the GET that stores it again, and
    // the install would fail with "noPreinstallCheck". So the cache is dropped every time the
    // dialog opens.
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
    /** Whether the app asks for permissions for the default user role, so the review has the checkbox for them. */
    const asksForUserRole = (installData?.userRolePermissions?.length ?? 0) > 0;
    const steps = choosable.length ? STEPS_WITH_SIDECARS : STEPS;
    const current: WizardStep = steps[step] ?? "App";
    const goTo = (name: WizardStep) => setStep(Math.max(0, steps.indexOf(name)));

    const chooseSidecars = useCallback((choice: Record<string, boolean>) => {
        setSidecarChoice(choice);
        setStep(STEPS_WITH_SIDECARS.indexOf("Review"));
    }, []);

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
        // keeps this wizard mounted while it is open (onOpenChange), so the result stays visible.
        // onInstalled here is only the local refetch of the host when the dialog closes.
        if (wasInstalled) {
            onInstalled?.();
        }
    };

    /** Runs the install. `grantUserRole` false keeps the default user role from getting what the app asks for it. */
    const execute = async (grantUserRole = true) => {
        goTo("Install");
        setInstalling(true);
        setRunSince(Date.now());
        setError(undefined);
        try {
            // A body only when there is a choice that differs from the default. An app without
            // optional sidecars sends none of them, and the grant for the default user role is on
            // unless the operator switched it off.
            const sidecars = choosable.length && sidecarChoice ? { sidecars: sidecarChoice } : undefined;
            const body = sidecars || !grantUserRole
                ? { ...sidecars, ...(grantUserRole ? {} : { userRolePermissions: false }) }
                : undefined;
            const response = await Axios.post<IAppInstallationResponse>(`${Config.backend_uri}/apps/install/${appId}`, body);
            setInstalled(response.data);
        } catch (e) {
            setError(messageOf(e, "Installation failed"));
        } finally {
            setInstalling(false);
        }
    };

    return (
        <WizardShell
            buttonLabel={t("Install")}
            hideButton={autoOpen}
            buttonIcon={<InstallDesktopIcon />}
            title={t("Install app")}
            open={open}
            onOpen={() => setOpen(true)}
            onClose={close}
            locked={installing}
            steps={steps}
            activeStep={step}
        >
            {current === "App" && (
                <Stack spacing={2}>
                    <Text variant="h6">{app.label}</Text>
                    {app.description && <Text variant="body2" color="muted">{app.description}</Text>}
                    <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
                        <Button variant="contained" onClick={() => setStep(1)}>{t("Next")}</Button>
                    </Box>
                </Stack>
            )}

            {current === "Sidecars" && (
                <Stack spacing={2}>
                    <Text variant="body2" color="muted">
                        {t("This app brings optional helper containers. Choose which of them run next to the app. You can change this later on the app page.")}
                    </Text>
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
                    {!isFetching && installData && (
                        <AppInstallReview
                            data={installData}
                            nodes={workflowNodesOf(app)}
                            sidecarChoice={choosable.length ? sidecarChoice : undefined}
                            managed={Boolean(app.managed)}
                        />
                    )}
                    {/* The one choice of the review: whether every user gets what the app asks for the
                        default user role. Its answer starts the installation. */}
                    {!isFetching && asksForUserRole && (
                        <AppUserRoleGrantForm grant actionRef={userRoleGrantFormRef} onChoice={execute} />
                    )}
                    <Box sx={{ display: "flex", justifyContent: "space-between", gap: 1 }}>
                        <Button onClick={() => setStep(step - 1)}>{t("Back")}</Button>
                        <Button
                            variant="contained"
                            disabled={!installData || isFetching}
                            onClick={() => (asksForUserRole ? userRoleGrantFormRef.current?.saved() : execute())}
                        >
                            {t("Run installation")}
                        </Button>
                    </Box>
                </Stack>
            )}

            {current === "Install" && (
                <Stack spacing={2}>
                    {/* It stays mounted after the run. The run document keeps the finished run,
                        so the log of a failure can be read next to the error. */}
                    <AppInstallProgress appId={appId} since={runSince} />

                    {!installing && error && <WizardRunFailed message={error} onBack={() => goTo("Review")} onClose={close} />}

                    {!installing && installed && (
                        <>
                            <Alert severity="success">{t("App installed successfully.")}</Alert>
                            <Box>
                                <Button size="small" onClick={() => setShowCredentials((value) => !value)}>
                                    {t("Show connection credentials")}
                                </Button>
                                <Collapse in={showCredentials}>
                                    <Text variant="caption" color="muted">
                                        {t("Note these now — they are not shown again.")}
                                    </Text>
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
        </WizardShell>
    );
}
