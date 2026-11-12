import type { IApp } from "herp-types";
import { useDataContextById } from "../../../app/dataContext/DataContext";
import Section from "../../../ui/section/Section";
import SectionContent from "../../../ui/section/SectionContent";
import SectionHeader from "../../../ui/section/SectionHeader";
import useConfiguration from "../../../utils/useConfiguration";
import { Avatar, Card, CardContent, CardHeader, Divider, Grid, List, ListItem, Typography } from "@mui/material";
import ExtensionIcon from "@mui/icons-material/Extension";
import { assetPreviewUrl } from "../../../components/assets/assetUtils";
import T from "../../../components/translation/Translation";
import React from "react";
import AppInstallWizard from "./AppInstallWizard";
import AppUpdateWizard from "./AppUpdateWizard";
import AppManageTaskRunner from "./AppManageTaskRunner";
import AppHealthIndicator from "./AppHealthIndicator";
import AppManageLifecycle from "./AppManageLifecycle";
import AppManageSettings from "./AppManageSettings";

/**
 * @file The page of one app: general facts (whether it acts as the user included), health, the
 * install or update wizard, its lifecycle (container, drift repair, uninstall), its tasks, and its
 * settings when the app declares any. The settings card is mounted anew whenever the record brings
 * another settings schema, so it reads the settings again with it.
 */

const AppManage = () => {
    const appId = useDataContextById<{_hid: string; contentId: string}>("contentId")?.contentId;
    const {data: app, refetch} = useConfiguration<IApp>(appId ? `/apps/${appId}` : undefined);

    if (!app) {
        return <>
            Loading app data
        </>
    }

    const infoList: {key: keyof IApp, label: string, value: string | number}[] = [
        {key: "name", label: "Name", value: app.name},
        {key: "version", label: "Version", value: app.version},
        {key: "installedVersion", label: "Installed Version", value: app.installedVersion ?? "not installed yet"},
        {key: "installed", label: "Installed", value: app.installed ? "Yes" : "No"},
        {key: "actAsUser", label: "Acts as user", value: app.actAsUser ? "Yes" : "No"},
        {key: "publicApiPrefix", label: "Public API", value: app.publicApiPrefix ? `/${app.publicApiPrefix}` : "No"},
        {key: "host", label: "Host", value: app.host},
        {key: "port", label: "Port", value: app.port},
    ];

    return <Section>
        <SectionHeader
            title={`Manage App ${app?.label}`}
            subtitle={app.description}
            avatar={app.icon
                ? <Avatar src={assetPreviewUrl(String(app.icon))} alt={String(app.label ?? app.name ?? "")} variant="rounded" sx={{ width: 48, height: 48 }}>
                    <ExtensionIcon />
                </Avatar>
                : undefined}
            actions={!app.installed
                ? <AppInstallWizard appId={app._hid.toString()} app={app} onInstalled={() => { refetch(); }} />
                : <AppUpdateWizard appId={app._hid.toString()} app={app} onUpdated={() => { refetch(); }} />}
        />
        <SectionContent>

             <Grid container spacing={2}>
                <Grid item xs={12} sm={6} md={4}>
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
                                <ListItem
                                    sx={{ display: "flex", justifyContent: "space-between", py: 0.5 }}
                                >
                                    <Typography variant="body2" color="text.secondary">
                                        <T>Status</T>
                                    </Typography>
                                    <AppHealthIndicator appId={app._hid.toString()} />
                                </ListItem>
                                <Divider />
                                {infoList.map((item) => (<React.Fragment key={item.key}>
                                    <ListItem
                                        sx={{ display: "flex", justifyContent: "space-between", py: 0.5 }}
                                    >
                                        <Typography variant="body2" color="text.secondary">
                                            <T>{item.label}</T>
                                        </Typography>
                                        <Typography variant="body2">{item.value}</Typography>
                                    </ListItem>
                                    <Divider />
                                </React.Fragment>))}

                            </List>
                        </CardContent>
                    </Card>
                </Grid>

                { /* Everything that acts on the app as a whole: container (managed only),
                     drift repair, uninstall/remove — rare actions, one card. */}
                <Grid item xs={12} sm={6} md={4}>
                    <AppManageLifecycle app={app} onChanged={() => { refetch(); }} />
                </Grid>

                { /* Tasks UI */}
                {app.installed && <Grid item xs={12} sm={6} md={4}>
                    <AppManageTaskRunner app={app} />
                </Grid>}

                {app.settingsSchema && <Grid item xs={12} sm={6} md={4}>
                    <AppManageSettings key={JSON.stringify(app.settingsSchema)} app={app} />
                </Grid>}
            </Grid>

            
        </SectionContent>
    </Section>
}

export default AppManage;