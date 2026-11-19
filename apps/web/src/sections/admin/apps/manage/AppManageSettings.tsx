import type { IApp, IAppSettingsUpdate, IAppSettingsView, IValues } from "herp-types";
import { Alert } from "herp-ui";
import { useState } from "react";
import Axios from "axios";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader } from "@mui/material";
import Config from "../../../../Config";
import Form from "../../../../components/forms/Form";
import { useT } from "../../../../components/translation/Translation";
import { getHid } from "../../../../utils/helper";
import { QUIET_FORBIDDEN } from "../../../../utils/quietStatuses";
import { serverErrorMessage } from "../../../../utils/serverErrorMessage";
import outer from "../../../../ui/spacing/outerSpacing.module.css";

/**
 * @file The settings card of an app's page, mounted for an app that declares settings: the settings
 * schema is the form schema, the stored values are the form values, and a save sends the whole
 * document as the form submits it. When the stored values do not fit the schema, the form shows
 * them as stored with the reason above it. Settings need the right App settings. The page shows
 * this card only to a viewer who holds it (`_can.settings`). Should the read still answer 403, that
 * answer stays out of the system-log bar (QUIET_FORBIDDEN), and the card stays away.
 */

export default function AppManageSettings({ app }: { app: IApp }) {
    const t = useT();
    const path = `/apps/${getHid(app._hid)}/settings`;
    const queryClient = useQueryClient();
    const [error, setError] = useState<string>();
    const [saved, setSaved] = useState(false);
    const { data: view, dataUpdatedAt } = useQuery<IAppSettingsView>(
        [path],
        { refetchOnWindowFocus: false, retry: false, meta: QUIET_FORBIDDEN.meta },
    );

    if (!view) {
        return null;
    }

    const submit = async (values: IValues) => {
        setError(undefined);
        setSaved(false);
        const update: IAppSettingsUpdate = { values };
        try {
            const response = await Axios.put<IAppSettingsView>(`${Config.backend_uri}${path}`, update);
            queryClient.setQueryData([path], response.data);
            setSaved(true);
        } catch (e) {
            setError(serverErrorMessage(e, t));
        }
    };

    return (
        <Card>
            <CardHeader
                title={t("Settings")}
                titleTypographyProps={{
                    variant: "h4",
                    component: "h2",
                }}
            />
            <CardContent>
                {view.error && (
                    <Alert severity="error" className={outer.mb2}>
                        {t("The stored settings do not fit the schema. The app gets none until they are saved again:")} {view.error}
                    </Alert>
                )}
                {error && <Alert severity="error" className={outer.mb2}>{error}</Alert>}
                {saved && <Alert severity="success" className={outer.mb2}>{t("Saved.")}</Alert>}
                {/* A new answer of the server is a new form: it starts from the values read. */}
                <Form
                    key={dataUpdatedAt}
                    hid="appSettings"
                    name="appSettings"
                    schema={view.schema}
                    values={{ _hid: "", ...view.values } as IValues}
                    publishContext={false}
                    onSubmit={submit}
                />
            </CardContent>
        </Card>
    );
}
