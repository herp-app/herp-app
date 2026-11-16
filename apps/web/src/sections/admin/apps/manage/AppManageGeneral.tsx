import type { IApp } from "herp-types";
import { Card, CardContent, CardHeader, Divider, List, ListItem, ListItemText, Typography } from "@mui/material";
import React from "react";
import T, { useT } from "../../../../components/translation/Translation";
import { getHid } from "../../../../utils/helper";
import AppHealthIndicator from "../shared/AppHealthIndicator";

/**
 * @file The general card on the page of one app: its health and the plain facts (name, versions,
 * whether it is installed, acts as the user or has a public api, host and port). Labels and fixed
 * values are translated. Each row is a dense list item with the label on the left and the value on
 * the right, without sx, so the herp-ui sweep can swap it easily.
 */

/** The label of a row takes the free space, so the value sits on the right. */
const LABEL_TYPOGRAPHY = { variant: "body2", color: "text.secondary" } as const;

export default function AppManageGeneral({ app, healthPollUntil }: {
    app: IApp;
    /** Poll the health until this time (ms), after a change of the app. */
    healthPollUntil?: number;
}) {
    const t = useT();
    const yesNo = (value: unknown) => (value ? t("Yes") : t("No"));
    const infoList: Array<{ key: keyof IApp; label: string; value: string | number }> = [
        { key: "name", label: "Name", value: app.name },
        { key: "version", label: "Version", value: app.version },
        { key: "installedVersion", label: "Installed Version", value: app.installedVersion ?? t("not installed yet") },
        { key: "installed", label: "Installed", value: yesNo(app.installed) },
        { key: "actAsUser", label: "Acts as user", value: yesNo(app.actAsUser) },
        { key: "publicApiPrefix", label: "Public API", value: app.publicApiPrefix ? `/${app.publicApiPrefix}` : t("No") },
        { key: "host", label: "Host", value: app.host },
        { key: "port", label: "Port", value: app.port },
    ];

    return (
        <Card>
            <CardHeader
                title={<T>General</T>}
                titleTypographyProps={{
                    variant: "h4",
                    component: "h2",
                }}
            />
            <CardContent>
                <List>
                    <ListItem dense>
                        <ListItemText primary={t("Status")} primaryTypographyProps={LABEL_TYPOGRAPHY} />
                        <AppHealthIndicator appId={getHid(app._hid)} pollUntil={healthPollUntil} />
                    </ListItem>
                    <Divider />
                    {infoList.map((item) => (<React.Fragment key={item.key}>
                        <ListItem dense>
                            <ListItemText primary={t(item.label)} primaryTypographyProps={LABEL_TYPOGRAPHY} />
                            <Typography variant="body2">{item.value}</Typography>
                        </ListItem>
                        <Divider />
                    </React.Fragment>))}
                </List>
            </CardContent>
        </Card>
    );
}
