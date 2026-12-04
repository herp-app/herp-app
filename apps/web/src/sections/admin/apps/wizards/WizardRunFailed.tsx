import { Button, Stack, Text } from "herp-ui";
import { useT } from "../../../../components/translation/Translation";
import AppRefusal from "../shared/AppRefusal";

/**
 * @file The end of a wizard run that failed: the reason, an optional hint on what to do next, a way
 * back to the review and a button that closes the wizard. A reason that lists problems, such as a
 * plan the server refused, shows each problem as its own line.
 */

export default function WizardRunFailed({ message, hint, onBack, onClose }: {
    message: string;
    /** A line below the reason, already translated, on what the operator can do now. */
    hint?: string;
    /** Goes back to the review step. */
    onBack: () => void;
    onClose: () => void;
}) {
    const t = useT();
    return (
        <>
            <AppRefusal severity="error" message={message} />
            {hint && <Text variant="body2" color="muted">{hint}</Text>}
            <Stack direction="row" spacing={1} justifyContent="flex-end">
                <Button onClick={onBack}>{t("Back")}</Button>
                <Button onClick={onClose}>{t("Close")}</Button>
            </Stack>
        </>
    );
}
