import type { ReactNode } from "react";
import { Alert, Button, Stack } from "herp-ui";
import { useT } from "../../../../components/translation/Translation";
import AppRefusal from "../shared/AppRefusal";
import { messageOf, refusalOf } from "../shared/appErrors";
import ReviewChecking from "./review/ReviewChecking";

/**
 * @file The review step of the two update wizards: the warning that an update cannot be undone, an
 * optional choice the wizard shows above the review, the review itself or the reason it could not
 * be read, and the buttons back and run. A reason that lists problems, such as a refused delivery
 * plan, says that the update is not possible and shows each problem as its own line. Any other
 * reason says that the new version could not be read. While the review is read, a line says what is
 * being checked (ReviewChecking).
 */

export default function UpdateReviewStep({ warning, choice, loading, failed, failure, canRun, onBack, onRun, children }: {
    /** The warning above the review. The operator reads it first. */
    warning: string;
    /** What the operator can choose before the run, such as the features. It stays while the review loads or is refused. */
    choice?: ReactNode;
    /** True while the review is read. */
    loading: boolean;
    /** Whether the read failed. */
    failed: boolean;
    /** The error of the failed read. Its message names the reason, often a packaging mistake. */
    failure?: unknown;
    /** Whether a review is there to agree to. */
    canRun: boolean;
    onBack: () => void;
    onRun: () => void;
    /** The content of the review. The wizard passes it once the review is read. */
    children: ReactNode;
}) {
    const t = useT();
    const message = messageOf(failure, "");
    const lead = refusalOf(message).lines.length > 0 ? t("Update not possible.") : t("The new version could not be read.");
    return (
        <Stack spacing={2}>
            <Alert severity="warning">{warning}</Alert>
            {choice}
            {loading && <ReviewChecking />}
            {!loading && failed && <AppRefusal severity="warning" lead={lead} message={message} />}
            {!loading && children}
            <Stack direction="row" spacing={1} justifyContent="space-between">
                <Button onClick={onBack}>{t("Back")}</Button>
                <Button variant="contained" disabled={!canRun || loading} onClick={onRun}>
                    {t("Run update")}
                </Button>
            </Stack>
        </Stack>
    );
}
