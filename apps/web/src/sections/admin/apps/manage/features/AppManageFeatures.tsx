import type { IAppReviewData } from "herp-types";
import type { IFeatureRow } from "../../shared/appFeatures";
import type { IAppReview } from "../../shared/useAppReview";
import { CircularProgress, SectionCard, Stack, StatusChip, Text } from "herp-ui";
import { useMemo, useState } from "react";
import { useT } from "../../../../../components/translation/Translation";
import AppRefusal from "../../shared/AppRefusal";
import { featureChipOf, featureRowsOf, type FeatureChipColor } from "../../shared/appFeatures";
import { messageOf } from "../../shared/appErrors";
import { neededByOf } from "../../shared/appReviewLabels";
import FeatureActivationWizard from "../../wizards/FeatureActivationWizard";
import ReviewRequirementLine from "../../wizards/review/ReviewRequirementLine";
import styles from "./AppManageFeatures.module.css";
import u from "../../../../../ui/layout/utils.module.css";

/**
 * @file The Features tab on the page of an installed app whose package has features. Like the
 * other tabs it frames its content in a card, titled Features with the icon of the tab. It lists
 * every feature of the package in package order, with the state the review without a choice gives
 * it: the chip of the install, update and activation reviews, "Off" for a feature the operator can
 * switch on, the description, what needs it, and for a feature that stays off why it does. The tab
 * has no switches. Its button opens the activation wizard, only when a feature can be switched on
 * or a feature that is already there can be taken over. The wizard stays while its dialog is open,
 * so the result of a run stays on screen when the answer read after it changes. The page keeps the
 * open tab mounted meanwhile (AppManage.tsx). When the server cannot answer (an update waits, the
 * package changed, the app cannot be reached), the tab says why and offers nothing.
 */

/** The chip of a row: the chip of the reviews, and "Off" for a row the operator can switch on. */
function chipOf(row: IFeatureRow, t: (text: string) => string): { label: string; color: FeatureChipColor } | undefined {
    return row.look === "switchable" ? { label: t("Off"), color: "default" } : featureChipOf(row.look, t);
}

/** One feature: its label and chip, then its description and lines. */
function FeatureState({ review, row }: { review: IAppReviewData; row: IFeatureRow }) {
    const t = useT();
    const chip = chipOf(row, t);
    return (
        <div data-look={row.look}>
            <div className={styles.head}>
                <Text component="span" variant="body2">{row.label}</Text>
                {chip && <StatusChip className={styles.chip} label={chip.label} color={chip.color} />}
            </div>
            <div className={styles.lines}>
                {row.description && <Text component="div" variant="caption" color="muted">{row.description}</Text>}
                {row.requiredBy.length > 0 && (
                    <Text component="div" variant="caption" color="muted">{neededByOf(review, row.requiredBy, t)}</Text>
                )}
                {/* Only a feature that stays off says what it needs: there, a requirement fails. */}
                {row.look === "staysOff" && row.requires.map((entry, index) => <ReviewRequirementLine key={index} review={review} entry={entry} />)}
            </div>
        </div>
    );
}

export default function AppManageFeatures({ appId, review }: {
    appId: string;
    /** The review of the features without a choice, as the page reads it. */
    review: IAppReview;
}) {
    const t = useT();
    // A refusal says why nothing can be switched on, so an earlier answer is not shown with it.
    const shown = review.error ? undefined : review.shown;
    const rows = useMemo(() => featureRowsOf(shown?.features ?? []), [shown]);
    const canActivate = rows.some((row) => row.look === "switchable" || row.look === "alreadyThere");
    // The page reads the answer again after a run. The wizard stays while its dialog shows the result.
    const [wizardOpen, setWizardOpen] = useState(false);

    return (
        <SectionCard title={t("Features")} icon="toggle_on">
            <Stack spacing={1}>
                {review.error && <AppRefusal severity="info" message={messageOf(review.error, "")} />}
                {!review.error && !shown && (
                    <Stack alignItems="center" className={u.py2}><CircularProgress size={20} /></Stack>
                )}
                {shown && rows.map((row) => <FeatureState key={row.hid} review={shown} row={row} />)}
                {(canActivate || wizardOpen) && <div><FeatureActivationWizard appId={appId} onOpenChange={setWizardOpen} /></div>}
            </Stack>
        </SectionCard>
    );
}
