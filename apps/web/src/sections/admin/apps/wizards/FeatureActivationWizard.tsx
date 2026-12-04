import type { IAppFeatureActivation } from "herp-types";
import type { IActivationResult } from "../shared/appReviewLabels";
import { Alert, Button, Icon, Stack, Text } from "herp-ui";
import { useState } from "react";
import Axios from "axios";
import Config from "../../../../Config";
import { useT } from "../../../../components/translation/Translation";
import AppRefusal from "../shared/AppRefusal";
import { activationChoiceOf } from "../shared/appFeatures";
import { messageOf } from "../shared/appErrors";
import { FEATURE_REVIEW_QUIET_STATUSES, appFeatureReviewPath, forgetFeatureReviewChoices, refreshAppQueries } from "../shared/appQueries";
import { activationResultOf } from "../shared/appReviewLabels";
import useAppReview from "../shared/useAppReview";
import AppInstallProgress from "./AppInstallProgress";
import AppInstallReview from "./AppInstallReview";
import ReviewFeatures from "./review/ReviewFeatures";
import WizardRunFailed from "./WizardRunFailed";
import WizardShell from "./WizardShell";
import ReviewChecking from "./review/ReviewChecking";

/**
 * @file The wizard that switches on features of an installed app, opened from the Features tab of
 * the app page. The steps are the review and the run. The review shows the Features section, preset
 * from today's state, and below it what the current choice applies: the other apps it switches on,
 * the requirements and the configuration. What the manifest asks for is never shown, since an
 * activation changes none of it. Each choice is read on its own, and "Switch on" runs only the
 * choice whose answer is on screen, without a chosen feature that answer shows switched on already.
 * While an answer loads, a line says what is being checked (ReviewChecking).
 * Without a choice it takes over the features that are already there. While the run is on its
 * way the dialog cannot be closed. The run step shows the live progress of the run, its steps and
 * its log, as the install and update wizards do, and keeps it after the end. Its end names what was
 * switched on, also in other apps, or shows why it failed with the hint to reapply, and Back reads
 * the review of the choice again. A request refused before the run wrote anything shows only why.
 * The reviews of a choice belong to one opening of the dialog. It tells its host when its dialog
 * opens and closes, so the host keeps it while the dialog shows the result.
 */

type WizardStep = "Review" | "Switch on";

const STEPS: Array<WizardStep> = ["Review", "Switch on"];

/** The refusal of the review of a choice the wizard expects: a choice the app cannot deliver. */
const CHOICE_QUIET_STATUSES: ReadonlyArray<number> = [400];

export default function FeatureActivationWizard({ appId, onOpenChange }: {
    appId: string;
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
    /** The operator's choice: the switchable features that are on. Undefined before the first change. */
    const [chosen, setChosen] = useState<Array<string>>();
    const [running, setRunning] = useState(false);
    /** The time this wizard started its run. The progress shows only a run started after it. */
    const [runSince, setRunSince] = useState<number>();
    /** What the run switched on, named from the review it ran. */
    const [result, setResult] = useState<IActivationResult>();
    /** Why the run failed. */
    const [error, setError] = useState<string>();

    // A choice that switches nothing on asks without a choice: the answer shows today's state. That
    // read shares its key with the app page, so it declares the page's quiet refusals.
    const choice = chosen?.length ? chosen : undefined;
    const review = useAppReview(appFeatureReviewPath(appId), choice, {
        enabled: open,
        quietStatuses: choice ? CHOICE_QUIET_STATUSES : FEATURE_REVIEW_QUIET_STATUSES,
    });
    const features = review.shown?.features ?? [];
    const posted = activationChoiceOf(features, chosen);
    const canRun = review.current && posted.length > 0;
    const current: WizardStep = STEPS[step] ?? "Review";

    const openWizard = () => {
        // An answer of a choice from an earlier opening may be out of date.
        forgetFeatureReviewChoices(appId);
        setOpen(true);
    };

    const close = () => {
        setOpen(false);
        setStep(0);
        setChosen(undefined);
        setRunning(false);
        setResult(undefined);
        setError(undefined);
    };

    /** Back from a failed run: the review of the choice is read again, the choice stays. */
    const back = () => {
        forgetFeatureReviewChoices(appId);
        setError(undefined);
        setStep(0);
    };

    const run = async () => {
        const ran = review.shown;
        setStep(STEPS.indexOf("Switch on"));
        setRunning(true);
        setRunSince(Date.now());
        setResult(undefined);
        setError(undefined);
        try {
            const response = await Axios.post<IAppFeatureActivation>(`${Config.backend_uri}/apps/${appId}/features`, { features: posted });
            setResult(activationResultOf(response.data, ran));
            // The choice is switched on, so its answer is out of date. Today's state is read again.
            setChosen(undefined);
            forgetFeatureReviewChoices(appId);
        } catch (e) {
            setError(messageOf(e, t("Switching on not possible.")));
        } finally {
            setRunning(false);
            // A failed run may have stopped partway, so the page loads the app again either way.
            void refreshAppQueries(appId);
        }
    };

    return (
        <WizardShell
            buttonLabel={t("Switch on features")}
            buttonIcon={<Icon name="add_circle_outline" size="md" />}
            title={t("Switch on features")}
            open={open}
            onOpen={openWizard}
            onClose={close}
            locked={running}
            steps={STEPS}
            activeStep={step}
        >
            {current === "Review" && (
                <Stack spacing={2}>
                    <Alert severity="warning">{t("Switching on cannot be undone here: taking a feature out again is manual work.")}</Alert>
                    {/* The switches come from the last good answer, so they stay while a new one loads or is refused. */}
                    <ReviewFeatures review={review.shown} chosen={chosen} onChoice={setChosen} />
                    {review.loading && <ReviewChecking />}
                    {!review.loading && review.error && (
                        <AppRefusal severity="warning" lead={t("Switching on not possible.")} message={messageOf(review.error, "")} />
                    )}
                    {review.current && review.shown && <AppInstallReview data={review.shown} activation />}
                    <Stack direction="row" justifyContent="flex-end">
                        <Button variant="contained" disabled={!canRun} onClick={run}>{t("Switch on")}</Button>
                    </Stack>
                </Stack>
            )}

            {current === "Switch on" && (
                <Stack spacing={2}>
                    {/* It stays mounted after the run. The run document keeps the finished run, so
                        the log of a failure can be read next to the error. A request refused before
                        the run wrote anything has no run of its own, so the progress then shows
                        nothing and the reason below says why. */}
                    <AppInstallProgress appId={appId} since={runSince} running={running} placeholder={t("Switching on…")} />

                    {!running && error && (
                        <WizardRunFailed
                            message={error}
                            hint={t("If the run stopped partway, Reapply configuration on this page puts the rest of a feature in place.")}
                            onBack={back}
                            onClose={close}
                        />
                    )}

                    {!running && result && (
                        <>
                            <Alert severity="success">
                                {result.activated.length > 0 && (
                                    <Text component="div" variant="body2">{`${t("Switched on:")} ${result.activated.join(", ")}.`}</Text>
                                )}
                                {result.alsoActivated.map((other) => (
                                    <Text key={other.app} component="div" variant="body2">
                                        {`${t("Also switched on in")} ${other.app}: ${other.features.join(", ")}.`}
                                    </Text>
                                ))}
                            </Alert>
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
