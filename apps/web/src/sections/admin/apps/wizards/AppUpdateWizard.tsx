import type { IApp } from "herp-types";
import { Alert, Button, Icon, Stack } from "herp-ui";
import { useEffect, useState } from "react";
import Axios from "axios";
import { useQuery } from "@tanstack/react-query";
import Config from "../../../../Config";
import { useT } from "../../../../components/translation/Translation";
import { messageOf } from "../shared/appErrors";
import { updateBodyOf } from "../shared/appFeatures";
import useAppReview from "../shared/useAppReview";
import AppInstallReview from "./AppInstallReview";
import AppInstallProgress from "./AppInstallProgress";
import ReviewFeatures from "./review/ReviewFeatures";
import UpdateReviewStep from "./UpdateReviewStep";
import UpdateVersionStep from "./UpdateVersionStep";
import WizardRunFailed from "./WizardRunFailed";
import WizardShell from "./WizardShell";
import { workflowNodesOf } from "./appWorkflowNodes";
import useUpdateCheck from "./useUpdateCheck";

/**
 * @file The update wizard of an app: find the waiting version, review what it brings and run the
 * update. The review gets the stored choice of optional sidecars for an app herp runs, because the
 * update keeps that choice. Above the review the operator can switch on features of the new
 * version. Each choice reads its own review, the run waits for the answer of the current choice and
 * posts it. Back and Next keep the choice, and Next asks a review that failed again. A check, another
 * waiting version and closing the dialog drop it, and the switches of the version before are gone
 * at once. Once the run started, the review is not read.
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
 * same kinds of things as an install. A feature new in this version is off until the operator
 * checks it. Without a choice the update posts no body.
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
    /** The operator's choice of features: the hids of the switchable features that are on. Undefined before the first change. */
    const [chosen, setChosen] = useState<Array<string>>();
    /**
     * Whether the operator reached the review of the version that waits. From then on the review is
     * read also on the version step, so Back and Next keep the switches, the choice and the answer,
     * also after a refused choice. It is set on every render of the review step, so it also holds
     * for a version that starts to wait while the review is open.
     */
    const [reached, setReached] = useState(false);
    if (step >= 1 && !reached) {
        setReached(true);
    }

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
        errorFallback: t("Could not fetch the app image"),
    });

    // The review GET reads the whole package, and the server stores what it answered. So it must
    // not run before the operator asked to see the update. It runs on the review step, and on the
    // version step once the review was reached. It stops once the run started: the version it
    // reviewed is then installed or the run failed, and Back shows the answer it kept. When another
    // version comes while the review is open, the read goes on without a choice. The empty choice
    // reads the review without a choice: an update switches on no new feature unless one is chosen.
    const review = useAppReview(reviewPath, chosen?.length ? chosen : undefined, {
        enabled: open && step < 2 && (reached || step >= 1) && !!pendingVersion,
        quietStatuses: [400],
    });
    // The path of the review names no version, so the last good answer may be of the version before.
    // The switches come only from an answer of the version that waits.
    const switchesFrom = review.shown?.version === pendingVersion ? review.shown : undefined;

    // Another version waits: the choice and the cached answers belong to the one before, so the
    // review starts over. This effect sits after the review read on purpose. The read takes its
    // options in an effect of its own, so that effect runs first, while the old choice is still in
    // the cache. A removal before it would make the read ask for the old choice once more.
    useEffect(() => {
        setChosen(undefined);
        setReached(false);
        forgetReview();
    }, [pendingVersion, forgetReview]);

    // A check may find another version, and it drops every cached review. So the review starts over
    // before the check, and nothing reads the review while the check runs.
    const checkAgain = () => {
        setChosen(undefined);
        setReached(false);
        return check();
    };

    const close = () => {
        const wasUpdated = updated !== undefined;
        setOpen(false);
        setStep(0);
        setUpdating(false);
        setUpdated(undefined);
        setChosen(undefined);
        setReached(false);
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
            const response = await Axios.post<{ updated: boolean; version: string }>(`${Config.backend_uri}/apps/${appId}/update`, updateBodyOf(chosen));
            setUpdated(response.data.version);
            forgetReview();
        } catch (e) {
            setError(messageOf(e, t("Update failed")));
        } finally {
            setUpdating(false);
        }
    };

    return (
        <WizardShell
            buttonLabel={t("Update")}
            buttonIcon={<Icon name="upgrade" size="md" />}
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
                    onCheck={app.managed ? checkAgain : undefined}
                    onNext={() => {
                        // A review that failed is asked again, because the app may answer now.
                        if (review.error && !review.loading) {
                            review.askAgain();
                        }
                        setStep(1);
                    }}
                />
            )}

            {step === 1 && (
                <UpdateReviewStep
                    warning={t("An update cannot be undone. Migrations only run forwards and the previous image is not kept — a backup is the way back.")}
                    // The switches come from the last good answer of this version, so they stay while a
                    // choice loads or is refused.
                    choice={<ReviewFeatures review={switchesFrom} chosen={chosen} onChoice={setChosen} />}
                    loading={review.loading}
                    failed={review.error !== undefined}
                    failure={review.error}
                    canRun={review.current}
                    onBack={() => setStep(0)}
                    onRun={execute}
                >
                    {/* The review only when it answers the current choice. */}
                    {review.current && review.shown && (
                        <AppInstallReview
                            data={review.shown}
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
