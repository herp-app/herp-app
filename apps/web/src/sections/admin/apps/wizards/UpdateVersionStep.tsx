import { Box, Chip, Stack } from "@mui/material";
import { Alert, Button, Text } from "herp-ui";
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
                <Text variant="body2" color="muted">{t("Installed")}</Text>
                <Chip size="small" variant="outlined" label={installedVersion} />
                {pendingVersion && (
                    <>
                        <Text variant="body2" color="muted">→</Text>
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
                <Text variant="body2" color="muted">{noUpdateHint}</Text>
            )}

            {error && <Alert severity="error">{error}</Alert>}

            <Box sx={{ display: "flex", justifyContent: "space-between", gap: 1 }}>
                {onCheck ? (
                    <Button loading={checking} onClick={onCheck}>
                        {t("Check for a new version")}
                    </Button>
                ) : <Box />}
                <Button variant="contained" disabled={!pendingVersion} onClick={onNext}>
                    {t("Next")}
                </Button>
            </Box>
        </Stack>
    );
}
