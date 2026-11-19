import type { ReactNode } from "react";
import { CircularProgress } from "herp-ui";
import { Alert, Box, Button, Stack } from "@mui/material";
import { LoadingButton } from "@mui/lab";
import { useT } from "../../../../components/translation/Translation";
import { messageOf } from "../shared/appErrors";

/**
 * @file The review step of the two update wizards: the warning that an update cannot be undone,
 * the review itself or the reason it could not be read, and the buttons back and run.
 */

export default function UpdateReviewStep({ warning, loading, failed, failure, canRun, onBack, onRun, children }: {
    /** The warning above the review. The operator reads it first. */
    warning: string;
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
    return (
        <Stack spacing={2}>
            <Alert severity="warning">{warning}</Alert>
            {loading && <Box sx={{ display: "flex", justifyContent: "center", py: 3 }}><CircularProgress /></Box>}
            {!loading && failed && (
                <Alert severity="warning">
                    {t("The new version could not be read.")} {messageOf(failure, "")}
                </Alert>
            )}
            {!loading && children}
            <Box sx={{ display: "flex", justifyContent: "space-between", gap: 1 }}>
                <Button onClick={onBack}>{t("Back")}</Button>
                <LoadingButton variant="contained" disabled={!canRun || loading} onClick={onRun}>
                    {t("Run update")}
                </LoadingButton>
            </Box>
        </Stack>
    );
}
