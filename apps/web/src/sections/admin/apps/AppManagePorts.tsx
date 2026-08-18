import type { IApp, IAppManifestIngress, IAppPublishedPort, ISchema, IValues } from "herp-types";
import type { FormActionRef } from "../../../components/forms/FormAction";
import { useMemo, useRef, useState } from "react";
import Axios from "axios";
import { useQuery } from "@tanstack/react-query";
import { Alert, Box, Typography } from "@mui/material";
import { LoadingButton } from "@mui/lab";
import Config from "../../../Config";
import Form from "../../../components/forms/Form";
import { Modal } from "../../../app/modal/Modal";
import { useT } from "../../../components/translation/Translation";
import generateTemporaryHid from "../../../utils/generateTemporaryHid";

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const PORTS_FORM_HID = generateTemporaryHid("Form");

export type PortsResponse = { ingress: Array<IAppManifestIngress>; published: Array<IAppPublishedPort> };

/** The react-query key both the lifecycle card's summary and this editor read — one cache entry,
 *  so a save here updates the line that shows the mapping there. */
export const portsQueryKey = (appId: string): [string] => [`/apps/${appId}/ports`];

/** How one mapping reads in a list: what the host offers → what the container listens on. */
export const formatPort = (port: IAppPublishedPort): string =>
    `${port.bindAddress ? `${port.bindAddress}:` : ""}${port.host} → ${port.container}/${port.protocol ?? "tcp"}`;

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
 * Rendered as a modal off the lifecycle card, because that is where the mapping is shown and
 * where the redeploy lives: docker cannot rebind a running container, so a saved mapping takes
 * effect when the container is next created — which is why saving comes in two flavours, one of
 * them "and redeploy", and that one leaves.
 */
export default function AppManagePorts({
    app, open, onClose, onRedeploy,
}: {
    app: IApp;
    open: boolean;
    onClose: () => void;
    /** Recreates the container — the lifecycle card's redeploy, so the run shows up in its state. */
    onRedeploy: () => Promise<void>;
}) {
    const t = useT();
    const appId = app._hid.toString();
    const [error, setError] = useState<string>();
    const [saved, setSaved] = useState(false);
    const [busy, setBusy] = useState<"save" | "saveRedeploy">();
    const actionRef = useRef<FormActionRef>(null);
    // What the pending submit is for. A ref, not state: the Form's submit callback is invoked
    // from `saved()` and would otherwise read the value as it was when the form last rendered.
    const intent = useRef<"save" | "saveRedeploy">("save");

    const { data, refetch } = useQuery<PortsResponse>(
        portsQueryKey(appId),
        { enabled: open && Boolean(app.managed), refetchOnWindowFocus: false, retry: false },
    );

    const ingress = useMemo(() => data?.ingress ?? [], [data]);
    const published = useMemo(() => data?.published ?? [], [data]);

    // Built once per answer from the server, not per render: the schema carries freshly generated
    // field hids, so rebuilding it while the operator types would remount the inputs under them.
    const schema = useMemo(
        () => Object.fromEntries(ingress.map((entry) => [keyOf(entry), portFields(entry)])) as unknown as ISchema,
        [ingress],
    );

    const values = useMemo(() => ({
        _hid: "",
        ...Object.fromEntries(ingress.map((entry) => {
            const current = published.find(
                (port) => Number(port.container) === entry.port && (port.protocol ?? "tcp") === (entry.protocol ?? "tcp"),
            );
            return [keyOf(entry), { host: current?.host, bindAddress: current?.bindAddress ?? "" }];
        })),
    } as unknown as IValues), [ingress, published]);

    if (!open || !ingress.length) {
        return null;
    }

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
            await refetch();
            if (intent.current === "saveRedeploy") {
                await onRedeploy();
                onClose();
                return;
            }
            setSaved(true);
        } catch (e) {
            setError(messageOf(e, "Could not save the ports"));
        }
    };

    const save = (mode: "save" | "saveRedeploy") => {
        intent.current = mode;
        setBusy(mode);
        actionRef.current?.saved(() => setBusy(undefined));
    };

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
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                    {t("What this app asks to have reachable from outside herp. Nothing is open until you map it.")}
                </Typography>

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
                    actionRef={actionRef}
                    showSaveButton={false}
                    onSubmit={submit}
                />

                <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 1, mt: 2 }}>
                    <LoadingButton
                        variant="outlined"
                        loading={busy === "save"}
                        disabled={busy !== undefined}
                        onClick={() => save("save")}
                    >
                        {t("Save")}
                    </LoadingButton>
                    <LoadingButton
                        variant="contained"
                        loading={busy === "saveRedeploy"}
                        disabled={busy !== undefined}
                        onClick={() => save("saveRedeploy")}
                    >
                        {t("Save & redeploy")}
                    </LoadingButton>
                </Box>
            </Box>
        </Modal>
    );
}
