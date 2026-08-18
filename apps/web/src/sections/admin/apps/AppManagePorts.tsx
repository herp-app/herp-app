import type { IApp, IAppManifestIngress, IAppPublishedPort, ISchema, IValues } from "herp-types";
import { useState } from "react";
import Axios from "axios";
import { useQuery } from "@tanstack/react-query";
import { Alert, Card, CardContent, CardHeader, Typography } from "@mui/material";
import Config from "../../../Config";
import Form from "../../../components/forms/Form";
import T, { useT } from "../../../components/translation/Translation";
import generateTemporaryHid from "../../../utils/generateTemporaryHid";

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const PORTS_FORM_HID = generateTemporaryHid("Form");

type PortsResponse = { ingress: Array<IAppManifestIngress>; published: Array<IAppPublishedPort> };

const messageOf = (e: unknown, fallback: string): string => {
    if (Axios.isAxiosError(e)) {
        return (e.response?.data as { message?: string })?.message ?? e.message;
    }
    return e instanceof Error ? e.message : fallback;
};

/** The form key for one declared port — the pair that identifies a listener. */
const keyOf = (entry: { port?: number; container?: number; protocol?: string }): string =>
    `p${entry.port ?? entry.container}_${entry.protocol ?? "tcp"}`;

/**
 * One asked-for port as two questions: which host port, and on which interface.
 *
 * Leaving the host port empty is the answer "not published" — the state every app starts in, and
 * the one an operator returns to by clearing the field.
 */
function portFields(entry: IAppManifestIngress): ISchema[string] {
    const protocol = entry.protocol ?? "tcp";
    return {
        _hid: generateTemporaryHid("Field__document"),
        type: "field",
        fieldType: "document",
        bundle: BUNDLE,
        name: keyOf(entry),
        label: `${entry.label} — ${entry.port}/${protocol}`,
        description: entry.description,
        optional: true,
        fields: {
            host: {
                _hid: generateTemporaryHid("Field__number"),
                type: "field",
                fieldType: "number",
                bundle: BUNDLE,
                name: "host",
                label: "Host port",
                description: "Empty means not published — nothing outside the docker network reaches this port",
                optional: true,
            },
            bindAddress: {
                _hid: generateTemporaryHid("Field__string"),
                type: "field",
                fieldType: "string",
                bundle: BUNDLE,
                name: "bindAddress",
                label: "Bind address",
                description: "Host interface to bind to, e.g. 10.0.0.5. Empty binds every interface (0.0.0.0)",
                optional: true,
            },
        },
    } as unknown as ISchema[string];
}

/**
 * What an app asks to have reachable from outside, and the operator's answer to it.
 *
 * The manifest asks — a backup client on another machine, a WebDAV mount in a file manager — and
 * this is where it is granted or not. The app never names a host port: which number it appears
 * under, and on which interface, is the only part that has to fit the machine it runs on, and
 * that is the operator's knowledge, not the author's.
 *
 * Nothing here restarts anything. Docker cannot rebind a running container, so a saved mapping
 * takes effect when the container is next created — which is the redeploy right next to this card.
 */
export default function AppManagePorts({ app }: { app: IApp }) {
    const t = useT();
    const appId = app._hid.toString();
    const [error, setError] = useState<string>();
    const [saved, setSaved] = useState(false);

    const { data, refetch } = useQuery<PortsResponse>(
        [`/apps/${appId}/ports`],
        { enabled: Boolean(app.managed), refetchOnWindowFocus: false, retry: false },
    );

    const ingress = data?.ingress ?? [];
    const published = data?.published ?? [];

    // An app that asks for nothing gets no card — an empty "Ports" heading reads as a setting
    // somebody forgot to fill in.
    if (!app.managed || !ingress.length) {
        return null;
    }

    const schema = Object.fromEntries(ingress.map((entry) => [keyOf(entry), portFields(entry)])) as unknown as ISchema;

    const values = {
        _hid: "",
        ...Object.fromEntries(ingress.map((entry) => {
            const current = published.find(
                (port) => Number(port.container) === entry.port && (port.protocol ?? "tcp") === (entry.protocol ?? "tcp"),
            );
            return [keyOf(entry), { host: current?.host, bindAddress: current?.bindAddress ?? "" }];
        })),
    } as unknown as IValues;

    const submit = async (submitted: IValues) => {
        setError(undefined);
        setSaved(false);

        const ports: Array<IAppPublishedPort> = [];
        for (const entry of ingress) {
            const value = (submitted as Record<string, unknown>)[keyOf(entry)] as { host?: unknown; bindAddress?: unknown } | undefined;
            const host = Number(value?.host);
            if (!host) {
                continue;
            }
            const bindAddress = String(value?.bindAddress ?? "").trim();
            ports.push({
                container: entry.port,
                host,
                protocol: entry.protocol ?? "tcp",
                ...(bindAddress ? { bindAddress } : {}),
            });
        }

        try {
            await Axios.put(`${Config.backend_uri}/apps/${appId}/ports`, { ports });
            setSaved(true);
            await refetch();
        } catch (e) {
            setError(messageOf(e, "Could not save the ports"));
        }
    };

    return (
        <Card>
            <CardHeader
                title={<T>Ports</T>}
                titleTypographyProps={{ variant: "h4", component: "h2" }}
                subheader={t("What this app asks to have reachable from outside herp. Nothing is open until you map it.")}
            />
            <CardContent>
                {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
                {saved && (
                    <Alert severity="info" sx={{ mb: 2 }}>
                        {t("Saved. A published port is bound when the container is created — redeploy to apply it.")}
                    </Alert>
                )}
                {ingress.some((entry) => entry.required !== false)
                    && !published.length
                    && (
                        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 2 }}>
                            {t("This app states it needs a port to be reachable — without one it runs, but nothing outside herp can reach it.")}
                        </Typography>
                    )}
                <Form
                    hid={PORTS_FORM_HID}
                    name="appPublishedPorts"
                    schema={schema}
                    publishContext={false}
                    values={values}
                    onSubmit={submit}
                />
            </CardContent>
        </Card>
    );
}
