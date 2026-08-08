import type { IMicroservice } from "herp-types";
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
import ServiceInstallWizard from "./ServiceInstallWizard";
import ServiceUpdateWizard from "./ServiceUpdateWizard";
import ServiceManageTaskRunner from "./ServiceManageTaskRunner";
import ServiceHealthIndicator from "./ServiceHealthIndicator";
import ServiceManageContainer from "./ServiceManageContainer";
import ServiceManageDelivery from "./ServiceManageDelivery";
import ServiceManageUninstall from "./ServiceManageUninstall";




const ServiceManage = () => {
    const serviceId = useDataContextById<{_hid: string; contentId: string}>("contentId")?.contentId;
    const {data: service, refetch} = useConfiguration<IMicroservice>(serviceId ? `/services/${serviceId}` : undefined);

    if (!service) {
        return <>
            Loading service data
        </>
    }

    const infoList: {key: keyof IMicroservice, label: string, value: string | number}[] = [
        {key: "name", label: "Name", value: service.name},
        {key: "version", label: "Version", value: service.version},
        {key: "installedVersion", label: "Installed Version", value: service.installedVersion ?? "not installed yet"},
        {key: "installed", label: "Installed", value: service.installed ? "Yes" : "No"},
        {key: "host", label: "Host", value: service.host},
        {key: "port", label: "Port", value: service.port},
    ];

    return <Section>
        <SectionHeader
            title={`Manage Service ${service?.label}`}
            subtitle={service.description}
            avatar={service.icon
                ? <Avatar src={assetPreviewUrl(String(service.icon))} alt={String(service.label ?? service.name ?? "")} variant="rounded" sx={{ width: 48, height: 48 }}>
                    <ExtensionIcon />
                </Avatar>
                : undefined}
            actions={!service.installed
                ? <ServiceInstallWizard serviceId={service._hid.toString()} service={service} onInstalled={() => { refetch(); }} />
                : <ServiceUpdateWizard serviceId={service._hid.toString()} service={service} onUpdated={() => { refetch(); }} />}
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
                                    <ServiceHealthIndicator serviceId={service._hid.toString()} />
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

                { /* Container lifecycle — core-managed services only */}
                {service.managed && <Grid item xs={12} sm={6} md={4}>
                    <ServiceManageContainer service={service} onChanged={() => { refetch(); }} />
                </Grid>}

                { /* Tasks UI */}
                {service.installed && <Grid item xs={12} sm={6} md={4}>
                    <ServiceManageTaskRunner service={service} />
                </Grid>}

                { /* Drift repair — installed services only */}
                {service.installed && <Grid item xs={12} sm={6} md={4}>
                    <ServiceManageDelivery service={service} />
                </Grid>}

                { /* The way out — uninstall, or remove a not-installed record */}
                <Grid item xs={12} sm={6} md={4}>
                    <ServiceManageUninstall service={service} onChanged={() => { refetch(); }} />
                </Grid>
            </Grid>

            
        </SectionContent>
    </Section>
}

export default ServiceManage;