import type { IApp, IAppInstallationResponse } from "herp-types";
import { Alert, Button, Collapse, Icon, Stack, Text } from "herp-ui";
import type { FormActionRef } from "../../../../components/forms/FormAction";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Axios from "axios";
import Config from "../../../../Config";
import { queryClient } from "../../../../utils/queryClient";
import { useT } from "../../../../components/translation/Translation";
import AppInstallReview from "./AppInstallReview";
import AppInstallProgress from "./AppInstallProgress";
import CodeView from "../shared/AppCodeView";
import AppRefusal from "../shared/AppRefusal";
import { installBodyOf } from "../shared/appFeatures";
import { appInstallReviewQueryKey } from "../shared/appQueries";
import AppSidecarChoiceForm from "../shared/AppSidecarChoiceForm";
import AppUserRoleGrantForm from "../shared/AppUserRoleGrantForm";
import { optionalSidecars } from "../shared/appSidecars";
import { messageOf } from "../shared/appErrors";
import useAppReview from "../shared/useAppReview";
import ReviewFeatures from "./review/ReviewFeatures";
import WizardRunFailed from "./WizardRunFailed";
import WizardShell from "./WizardShell";
import { workflowNodesOf } from "./appWorkflowNodes";
import ReviewChecking from "./review/ReviewChecking";

/**
 * @file The install wizard of an app: intro, the choice of optional sidecars, review of what the app
 * delivers (with the choice of its features above it, and a checkbox for the permissions it asks for
 * the default user role), and the run itself. It tells its host when its dialog opens and closes, so
 * the host can keep it mounted while the dialog shows the result. Each change of the features asks
 * the server for the review of that choice. The switches, the sidecar step and the checkbox come
 * from the last good answer, so they stay while an answer loads or is refused, and Run waits for the
 * answer of the current choice. While it waits, a line says what is being checked (ReviewChecking). A review the server refuses shows the server's reason, and Next
 * asks it again, so an app that answers again or was fixed can be reviewed without a new dialog.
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
    /**
     * The operator's choice of features: the hids of the switchable features that are on. Undefined
     * until the first change, so the install POST then sends no features.
     */
    const [chosen, setChosen] = useState<Array<string>>();
    /**
     * Whether the operator left the intro in this dialog. From then on the review is read until the
     * dialog closes, so Back to the intro keeps the switches, the choice and the last answer. The read
     * keeps its key, so a refused review is asked again only when Next asks for it (`askAgain`).
     */
    const [reached, setReached] = useState(false);
    if (step >= 1 && !reached) {
        setReached(true);
    }
    const sidecarFormRef = useRef<FormActionRef>(null);
    const userRoleGrantFormRef = useRef<FormActionRef>(null);

    // The review is read once the operator leaves the intro, once per choice of features. The server
    // stores what this GET answered, and the install POST is checked against it. A refused choice
    // comes back the same when asked again, so it is asked once, and the review step shows its reason.
    const review = useAppReview(appInstallReviewQueryKey(appId)[0], chosen, { enabled: open && reached, quietStatuses: [400] });
    /** The last good answer. It stays while the answer of a new choice loads or is refused. */
    const shown = review.shown;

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

    // Only for an app herp runs: for any other app nothing would start the sidecars. The list comes
    // from the last good answer, so a refused choice of features never takes the sidecar step away.
    const choosable = useMemo(
        () => (app.managed ? optionalSidecars(shown?.sidecars) : []),
        [app.managed, shown?.sidecars],
    );
    /**
     * Whether the app asks for permissions for the default user role, so the review has the checkbox
     * for them. From the last good answer, so the checkbox keeps its answer while a choice loads.
     */
    const asksForUserRole = (shown?.userRolePermissions?.length ?? 0) > 0;
    const steps = choosable.length ? STEPS_WITH_SIDECARS : STEPS;
    const current: WizardStep = steps[step] ?? "App";
    const goTo = (name: WizardStep) => setStep(Math.max(0, steps.indexOf(name)));

    // Next towards the review: a review that failed is asked again, because the app may answer now.
    // A read that is already on its way is not asked twice.
    const { error: reviewError, loading: reviewLoading, askAgain } = review;
    const askAgainIfFailed = useCallback(() => {
        if (reviewError && !reviewLoading) {
            askAgain();
        }
    }, [reviewError, reviewLoading, askAgain]);

    const chooseSidecars = useCallback((choice: Record<string, boolean>) => {
        setSidecarChoice(choice);
        askAgainIfFailed();
        setStep(STEPS_WITH_SIDECARS.indexOf("Review"));
    }, [askAgainIfFailed]);

    const close = () => {
        const wasInstalled = installed !== undefined;
        setOpen(false);
        setStep(0);
        setInstalling(false);
        setInstalled(undefined);
        setError(undefined);
        setShowCredentials(false);
        setSidecarChoice(undefined);
        setChosen(undefined);
        setReached(false);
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
            // optional sidecars sends none of them, the grant for the default user role is on
            // unless the operator switched it off, and the features are sent once the operator
            // chose. Run is enabled only while the answer on screen belongs to that choice.
            const body = installBodyOf({ sidecars: choosable.length ? sidecarChoice : undefined, grantUserRole, features: chosen });
            const response = await Axios.post<IAppInstallationResponse>(`${Config.backend_uri}/apps/install/${appId}`, body);
            setInstalled(response.data);
        } catch (e) {
            setError(messageOf(e, t("Installation failed")));
        } finally {
            setInstalling(false);
        }
    };

    return (
        <WizardShell
            buttonLabel={t("Install")}
            hideButton={autoOpen}
            buttonIcon={<Icon name="install_desktop" size="md" />}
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
                    <Stack direction="row" justifyContent="flex-end">
                        <Button variant="contained" onClick={() => { askAgainIfFailed(); setStep(1); }}>{t("Next")}</Button>
                    </Stack>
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
                    {/* The switches come from the last good answer, so they stay while the answer of a
                        new choice loads or is refused. */}
                    <ReviewFeatures review={shown} chosen={chosen} onChoice={setChosen} />
                    {review.loading && <ReviewChecking />}
                    {/* The reason of the server: a refused choice or package, or an app that cannot be reached. */}
                    {!review.loading && review.error && (
                        <AppRefusal severity="warning" lead={t("Installation not possible.")} message={messageOf(review.error, "")} />
                    )}
                    {/* The review only when it belongs to the current choice. */}
                    {review.current && shown && (
                        <AppInstallReview
                            data={shown}
                            nodes={workflowNodesOf(app)}
                            sidecarChoice={choosable.length ? sidecarChoice : undefined}
                            managed={Boolean(app.managed)}
                        />
                    )}
                    {/* The one choice of the review: whether every user gets what the app asks for the
                        default user role. Its answer starts the installation. It stays mounted while
                        answers load, so it keeps the operator's answer. */}
                    {asksForUserRole && (
                        <AppUserRoleGrantForm grant actionRef={userRoleGrantFormRef} onChoice={execute} />
                    )}
                    <Stack direction="row" spacing={1} justifyContent="space-between">
                        <Button onClick={() => setStep(step - 1)}>{t("Back")}</Button>
                        <Button
                            variant="contained"
                            disabled={!review.current}
                            onClick={() => (asksForUserRole ? userRoleGrantFormRef.current?.saved() : execute())}
                        >
                            {t("Run installation")}
                        </Button>
                    </Stack>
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
                            <div>
                                <Button size="small" onClick={() => setShowCredentials((value) => !value)}>
                                    {t("Show connection credentials")}
                                </Button>
                                <Collapse in={showCredentials}>
                                    <Text variant="caption" color="muted">
                                        {t("Note these now — they are not shown again.")}
                                    </Text>
                                    <CodeView>{JSON.stringify(installed, undefined, 4)}</CodeView>
                                </Collapse>
                            </div>
                            <Stack direction="row" justifyContent="flex-end">
                                <Button variant="contained" onClick={close}>{t("Done")}</Button>
                            </Stack>
                        </>
                    )}
                </Stack>
            )}
        </WizardShell>
    );
}
