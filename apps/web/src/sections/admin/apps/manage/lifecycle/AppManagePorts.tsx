import type { IApp, IAppIngressPort, IAppPublishedPort, ISchema, IValues } from "herp-types";
import { Alert, Text } from "herp-ui";
import { useCallback, useMemo } from "react";
import Axios from "axios";
import { useQuery } from "@tanstack/react-query";
import { Box } from "@mui/material";
import Config from "../../../../../Config";
import Form from "../../../../../components/forms/Form";
import { Modal } from "../../../../../app/modal/Modal";
import { useT } from "../../../../../components/translation/Translation";
import generateTemporaryHid from "../../../../../utils/generateTemporaryHid";
import { portsQueryKey } from "../../shared/appQueries";
import { getHid } from "../../../../../utils/helper";
import { portFormKey, portsFromForm, publishedFor } from "./appPorts";
import SaveOrRedeployButtons from "./SaveOrRedeployButtons";
import useSaveOrRedeploy from "./useSaveOrRedeploy";
import { APP_FORM_BUNDLE } from "../../shared/appFormBundle";
import outer from "../../../../../ui/spacing/outerSpacing.module.css";
import u from "../../../../../ui/layout/utils.module.css";

/**
 * @file The ports editor of a managed app: maps the ports the app asks for onto host ports, with a
 * save and a save that also redeploys. It reads the ports under `portsQueryKey`, the same cache
 * entry as the summary line in the lifecycle card. A port of a sidecar is its own entry, labelled
 * with the sidecar, and its mapping names the sidecar (see appPorts.ts).
 */

const PORTS_FORM_HID = generateTemporaryHid("Form");

export type PortsResponse = { ingress: Array<IAppIngressPort>; published: Array<IAppPublishedPort> };

/** How one mapping reads in a list: what the host offers → what the container listens on. */
export const formatPort = (port: IAppPublishedPort): string =>
    `${port.bindAddress ? `${port.bindAddress}:` : ""}${port.host} → ${port.container}/${port.protocol ?? "tcp"}`;

/**
 * The form fields of one port the app asks for: the host port and the interface. An empty host
 * port means the port is not published.
 */
function portFields(entry: IAppIngressPort, sidecarLabel: string): ISchema[string] {
    const protocol = entry.protocol ?? "tcp";
    return {
        _hid: generateTemporaryHid("Field__document"),
        type: "field",
        fieldType: "document",
        bundle: APP_FORM_BUNDLE,
        name: portFormKey(entry),
        label: `${entry.label} — ${entry.port}/${protocol}${entry.sidecar ? ` · ${sidecarLabel}` : ""}`,
        description: entry.description,
        optional: true,
        fields: {
            host: {
                _hid: generateTemporaryHid("Field__number"),
                type: "field",
                fieldType: "number",
                bundle: APP_FORM_BUNDLE,
                name: "host",
                label: "Host port",
                description: "Empty means not published — nothing outside the docker network reaches this port",
                optional: true,
            },
            bindAddress: {
                _hid: generateTemporaryHid("Field__string"),
                type: "field",
                fieldType: "string",
                bundle: APP_FORM_BUNDLE,
                name: "bindAddress",
                label: "Bind address",
                description: "Host interface to bind to, e.g. 10.0.0.5. Empty binds every interface (0.0.0.0)",
                optional: true,
            },
        },
    } as unknown as ISchema[string];
}

/**
 * The dialog for the ports an app asks to have reachable from outside. The manifest of the app
 * names the container ports. The operator picks the host port and the interface for each.
 *
 * Docker cannot change the ports of a running container, so a saved mapping takes effect when
 * the container is next created. That is why there is a save, and a save that also redeploys
 * and closes the dialog.
 */
export default function AppManagePorts({
    app, open, onClose, onRedeploy,
}: {
    app: IApp;
    open: boolean;
    onClose: () => void;
    /** Recreates the container. It is the redeploy of the lifecycle card, so the run shows up in its state. */
    onRedeploy: () => Promise<void>;
}) {
    const t = useT();
    const appId = getHid(app._hid);
    const { data, refetch } = useQuery<PortsResponse>(
        portsQueryKey(appId),
        { enabled: open && Boolean(app.managed), refetchOnWindowFocus: false, retry: false },
    );

    const ingress = useMemo(() => data?.ingress ?? [], [data]);
    const published = useMemo(() => data?.published ?? [], [data]);

    // Built once per answer of the server, not per render. The schema gets new field hids each
    // time it is built, and the inputs would be mounted anew while the operator types.
    const schema = useMemo(
        () => Object.fromEntries(ingress.map((entry) => [
            portFormKey(entry),
            portFields(entry, t("Sidecar $name", { "$name": entry.sidecar ?? "" })),
        ])) as unknown as ISchema,
        [ingress, t],
    );

    const values = useMemo(() => ({
        _hid: "",
        ...Object.fromEntries(ingress.map((entry) => {
            const current = publishedFor(entry, published);
            return [portFormKey(entry), { host: current?.host, bindAddress: current?.bindAddress ?? "" }];
        })),
    } as unknown as IValues), [ingress, published]);

    const write = useCallback(async (submitted: IValues) => {
        const ports = portsFromForm(ingress, submitted as Record<string, unknown>);
        await Axios.put(`${Config.backend_uri}/apps/${appId}/ports`, { ports });
        await refetch();
    }, [appId, ingress, refetch]);

    const { error, saved, busy, actionRef, submit, save } = useSaveOrRedeploy<IValues>({
        write,
        onRedeploy,
        onClose,
        errorFallback: "Could not save the ports",
    });

    if (!open || !ingress.length) {
        return null;
    }

    return (
        <Modal
            open={open}
            label={t("Manage ports")}
            size="md"
            showApply={false}
            canClose={() => busy === undefined}
            onClose={onClose}
        >
            <Box sx={{ p: 2 }}>
                <Text className={u.mb2} variant="body2" color="muted">
                    {t("What this app asks to have reachable from outside herp. Nothing is open until you map it.")}
                </Text>

                {error && <Alert severity="error" className={outer.mb2}>{error}</Alert>}
                {saved && (
                    <Alert severity="info" className={outer.mb2}>
                        {t("Saved. A published port is bound when the container is created — redeploy to apply it.")}
                    </Alert>
                )}
                {ingress.some((entry) => entry.required !== false)
                    && !published.length
                    && (
                        <Text className={`${u.block} ${u.mb2}`} variant="caption" color="muted">
                            {t("This app states it needs a port to be reachable — without one it runs, but nothing outside herp can reach it.")}
                        </Text>
                    )}

                <Form
                    hid={PORTS_FORM_HID}
                    name="appPublishedPorts"
                    schema={schema}
                    publishContext={false}
                    values={values}
                    actionRef={actionRef}
                    showSaveButton={false}
                    onSubmit={submit}
                />

                <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 1, mt: 2 }}>
                    <SaveOrRedeployButtons busy={busy} onSave={save} />
                </Box>
            </Box>
        </Modal>
    );
}
