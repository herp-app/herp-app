import { CircularProgress, Stack, Text } from "herp-ui";
import { useT } from "../../../../../components/translation/Translation";
import u from "../../../../../ui/layout/utils.module.css";

/**
 * @file What the install, update and activation reviews show while the server reviews a package or
 * a choice of features: a spinner and one line that says what is being checked, so the wait and the
 * disabled run button have a reason on screen. The server reports no phases for a review, so the
 * line names what the review checks as a whole.
 */

export default function ReviewChecking() {
    const t = useT();
    return (
        <Stack direction="row" spacing={1} alignItems="center" justifyContent="center" className={u.py3}>
            <CircularProgress size={20} />
            <Text variant="body2" color="muted">{t("Checking dependencies and possible conflicts…")}</Text>
        </Stack>
    );
}
