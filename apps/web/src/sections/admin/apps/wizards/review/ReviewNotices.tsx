import { Box } from "@mui/material";
import { Alert, Text } from "herp-ui";
import { useT } from "../../../../../components/translation/Translation";
import u from "../../../../../ui/layout/utils.module.css";

/**
 * @file The two warnings of the install review: the app acts as the signed-in user, and the app
 * gets a public api through herp Cloud.
 */

/** The warning that the app reads and writes with the rights of the user who calls it. */
export function ReviewActAsUser() {
    const t = useT();
    return (
        <Box>
            <Text className={u.mb05} variant="subtitle2">{t("Acting as the user")}</Text>
            <Alert severity="warning">
                {t("Every signed-in request to the app's api — from its pages and widgets, or from another app acting for the user — and each of its workflow nodes carries a short-lived token of that user: the app reads and writes data with that user's permissions. It cannot administer the installation, except through workflows it starts, which run as that user with all of their rights. The records it writes name that user.")}
            </Alert>
        </Box>
    );
}

/** The warning that herp Cloud reaches the api of the app from the internet under this prefix. */
export function ReviewPublicApi({ prefix }: { prefix: string }) {
    const t = useT();
    return (
        <Box>
            <Text className={u.mb05} variant="subtitle2">{t("A public api through herp Cloud")}</Text>
            <Alert severity="warning">
                {t("herp Cloud will reach this app's api from the internet under https://<slug>.cloud.herp.app/$prefix$/… — once this instance is connected and the subscription covers the app. Every call needs an api key with cloud access and runs with the rights of the key's user. You can move the prefix or take the public api away on the app's page.", { "$prefix$": prefix })}
            </Alert>
        </Box>
    );
}
