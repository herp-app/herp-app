import { Box, Button, Chip, Stack, Typography } from "@mui/material";
import { Alert } from "herp-ui";
import { LoadingButton } from "@mui/lab";
import { useT } from "../../../../components/translation/Translation";

/**
 * @file The first step of the two update wizards: the installed version, the version that waits,
 * the button that checks for a new one, and the way on to the review.
 */

export default function UpdateVersionStep({
    installedVersion, pendingVersion, checked, noUpdateHint, error, checking, onCheck, onNext,
}: {
    installedVersion?: string;
    /** The version that waits. Without one there is no way on. */
    pendingVersion?: string;
    /** Whether a check ran since the dialog opened. */
    checked: boolean;
    /** What to say while no version waits and no check ran yet. */
    noUpdateHint: string;
    error?: string;
    checking: boolean;
    /** Looks for a new version. Without it there is no check button. */
    onCheck?: () => void;
    onNext: () => void;
}) {
    const t = useT();
    return (
        <Stack spacing={2}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                <Typography variant="body2" color="text.secondary">{t("Installed")}</Typography>
                <Chip size="small" variant="outlined" label={installedVersion} />
                {pendingVersion && (
                    <>
                        <Typography variant="body2" color="text.secondary">→</Typography>
                        <Chip size="small" color="primary" label={pendingVersion} />
                    </>
                )}
            </Box>

            {/* The usual answer of a check: the image was pulled and is the build that is
                already installed. */}
            {!pendingVersion && checked && (
                <Alert severity="success">
                    {t("The image is the version you already have — there is nothing to update.")}
                </Alert>
            )}

            {!pendingVersion && !checked && (
                <Typography variant="body2" color="text.secondary">{noUpdateHint}</Typography>
            )}

            {error && <Alert severity="error">{error}</Alert>}

            <Box sx={{ display: "flex", justifyContent: "space-between", gap: 1 }}>
                {onCheck ? (
                    <LoadingButton loading={checking} onClick={onCheck}>
                        {t("Check for a new version")}
                    </LoadingButton>
                ) : <Box />}
                <Button variant="contained" disabled={!pendingVersion} onClick={onNext}>
                    {t("Next")}
                </Button>
            </Box>
        </Stack>
    );
}
