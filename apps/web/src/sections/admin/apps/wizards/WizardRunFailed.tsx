import { Box, Button } from "@mui/material";
import { Alert } from "herp-ui";
import { useT } from "../../../../components/translation/Translation";

/**
 * @file The end of a wizard run that failed: the reason, a way back to the review and a button
 * that closes the wizard.
 */

export default function WizardRunFailed({ message, onBack, onClose }: {
    message: string;
    /** Goes back to the review step. */
    onBack: () => void;
    onClose: () => void;
}) {
    const t = useT();
    return (
        <>
            <Alert severity="error">{message}</Alert>
            <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 1 }}>
                <Button onClick={onBack}>{t("Back")}</Button>
                <Button onClick={onClose}>{t("Close")}</Button>
            </Box>
        </>
    );
}
