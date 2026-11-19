import type { ChipProps } from "@mui/material";
import { Alert } from "herp-ui";
import type {
    CloudConnectEntitlementState, CloudConnectTunnelReason, CloudConnectTunnelState, ICloudConnectClaimRequest,
    ICloudConnectStatus, ICloudConnectTunnelRequest, ISchema, IValues,
} from "herp-types";
import type { ICloudFeatures } from "herp-types/cloud";
import type { ReactNode } from "react";
import type { FormActionRef } from "../../../components/forms/FormAction";
import type { ErrorResponse } from "../../../utils/queryErrorNotification";
import type { CloudPairingState, ICloudCardTenant } from "./cloudConnectStatus";
import { useCallback, useMemo, useRef, useState } from "react";
import Axios from "axios";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
    Box,
    Button,
    Card,
    CardContent,
    CardHeader,
    Chip,
    Dialog,
    DialogActions,
    DialogContent,
    DialogContentText,
    DialogTitle,
    Divider,
    Skeleton,
    Tooltip,
    Typography,
} from "@mui/material";
import { LoadingButton } from "@mui/lab";
import CloudOffIcon from "@mui/icons-material/CloudOff";
import CloudSyncIcon from "@mui/icons-material/CloudSync";
import LinkIcon from "@mui/icons-material/Link";
import { CLOUD_CLAIM_LABEL_MAX_LENGTH } from "herp-types/cloud";
import Config from "../../../Config";
import ToggleableDate from "../../../components/dates/ToggleableDate";
import Form from "../../../components/forms/Form";
import { useT } from "../../../components/translation/Translation";
import useContent from "../../../utils/useContent";
import { isNotFoundError } from "../../../utils/useContentById";

/**
 * @file The Cloud Connect card on the System dashboard: the pairing state, the public address, the
 * tunnel and the entitlement as status rows, the switch whether the instance is reachable from
 * outside (saved at once), problem lines as warnings, the pairing form (code and
 * instance name, a hard-coded schema in the Form component) and reconnect / disconnect for those who
 * manage Cloud Connect. Renders nothing while Cloud Connect is switched off.
 */
import {
    CLOUD_PUBLIC_DOMAIN, CLOUD_STATUS_QUERY, cloudCardActionsOf, cloudPairingStateOf, cloudStatusOf,
    cloudStatusRefetchInterval, suggestedInstanceName,
} from "./cloudConnectStatus";
import outer from "../../../ui/spacing/outerSpacing.module.css";

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/** FieldStringDefault — named only to hand it its `maxLength`, which also counts down under the input. */
const STRING_WIDGET = "FieldWidgetType.6278e30659d65733ff7a1588";

/** The pairing input: the code from the console and the name the console shows for this instance. */
const PAIRING_SCHEMA: ISchema = {
    code: {
        _hid: "Field__string.6ad0c1ea8a2b9f7fdc456abf",
        type: "field",
        fieldType: "string",
        bundle: BUNDLE,
        name: "code",
        label: "Pairing code",
    } as unknown as ISchema[string],
    label: {
        _hid: "Field__string.6ad0c1ea56fa45e8c8e91208",
        type: "field",
        fieldType: "string",
        bundle: BUNDLE,
        name: "label",
        label: "Instance name",
        defaultInputWidget: {
            widgetType: STRING_WIDGET,
            configuration: { maxLength: CLOUD_CLAIM_LABEL_MAX_LENGTH },
        },
    } as unknown as ISchema[string],
};

/** The operator's switch whether the instance is reachable from outside through the tunnel. */
const TUNNEL_SCHEMA: ISchema = {
    enabled: {
        _hid: "Field__boolean.6af2ad28dbc0ea94450f7f31",
        type: "field",
        fieldType: "boolean",
        bundle: BUNDLE,
        name: "enabled",
        label: "Reachable from outside (tunnel)",
    } as unknown as ISchema[string],
};

type ChipColor = ChipProps["color"];

const PAIRING_CHIPS: Record<CloudPairingState, { label: string; color: ChipColor }> = {
    "not-paired": { label: "Not paired", color: "default" },
    paired: { label: "Paired", color: "success" },
    unknown: { label: "Unknown to the cloud", color: "warning" },
    revoked: { label: "Revoked", color: "error" },
};

const TUNNEL_CHIPS: Record<CloudConnectTunnelState, { label: string; color: ChipColor }> = {
    idle: { label: "Idle", color: "default" },
    connecting: { label: "Connecting", color: "info" },
    online: { label: "Online", color: "success" },
    backoff: { label: "Reconnecting", color: "warning" },
    disconnecting: { label: "Disconnecting", color: "default" },
    stopped: { label: "Stopped", color: "error" },
};

/** Why the tunnel is where it is, in words; the relay's or the core's own sentence sits in the tooltip. */
const TUNNEL_REASONS: Record<CloudConnectTunnelReason, string> = {
    "transport": "Connection lost",
    "heartbeat-timeout": "The relay stopped answering",
    "identity": "The instance key is missing or wrong",
    "debug-logging": "Socket debug logging is on",
    "token-invalid": "The relay refused the instance token",
    "token-expired": "The clock is out of step with the relay",
    "instance-revoked": "Revoked by herp Cloud",
    "instance-unknown": "Unknown to herp Cloud",
    "protocol-unsupported": "This herp version is too old for herp Cloud",
    "rate-limited": "Too many connection attempts",
    "replaced": "Another connection took over",
    "relay-shutdown": "The relay is restarting",
    "disabled": "Switched off",
};

const ENTITLEMENT_CHIPS: Record<CloudConnectEntitlementState, { label: string; color: ChipColor }> = {
    none: { label: "Not granted", color: "default" },
    valid: { label: "Valid", color: "success" },
    grace: { label: "Grace period", color: "warning" },
    expired: { label: "Expired", color: "error" },
    invalid: { label: "Invalid", color: "error" },
};

const messageOf = (e: unknown, fallback: string): string => {
    if (Axios.isAxiosError(e)) {
        return (e.response?.data as { message?: string })?.message ?? e.message;
    }
    return e instanceof Error ? e.message : fallback;
};

/** One fact, in the same label/value rows the other System cards use. */
function Row({ label, children }: { label: string; children: ReactNode }) {
    return (
        <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 2, mb: 1 }}>
            <Typography variant="body2" color="text.secondary" sx={{ flexShrink: 0 }}>{label}</Typography>
            <Box sx={{ minWidth: 0, textAlign: "right", overflowWrap: "anywhere" }}>{children}</Box>
        </Box>
    );
}

/** The features the card names; keys it does not know (apps, newer ones) stay unnamed. */
function FeatureChips({ features }: { features: ICloudFeatures }) {
    const t = useT();
    const requestsPerDay = features["relay.requestsPerDay"];
    return (
        <Box sx={{ display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 0.5 }}>
            <Chip
                size="small"
                label={t("Public API")}
                color={features.relay ? "success" : "default"}
                variant={features.relay ? "filled" : "outlined"}
            />
            {features.relay && typeof requestsPerDay === "number" && (
                <Chip size="small" variant="outlined" label={t("$count requests per day", { "$count": requestsPerDay })} />
            )}
            {features.remoteUi && <Chip size="small" color="success" label={t("Remote UI")} />}
        </Box>
    );
}

/**
 * The System dashboard's Cloud Connect card: whether and how this installation is paired with herp
 * Cloud, and the pairing itself.
 *
 * Mounted as the `cloud` slot override, fed by `/cloud/status`. It shows only what applies: nothing
 * where Cloud Connect is switched off (the route does not exist), the pairing form for a viewer who
 * may pair an unpaired instance, otherwise the pairing, the tunnel and the entitlement as rows, and
 * the problems the core reports. Reconnect and disconnect appear only for a viewer who manages Cloud
 * Connect and only where they can work (see `cloudCardActionsOf`).
 *
 * Every action reports inline in the card, like the other System cards — no toasts. Each answers the
 * new status, which replaces the cached one; while the tunnel is on its way somewhere, the card asks
 * again every ten seconds.
 */
const SystemCloudCard = () => {
    const t = useT();
    const queryClient = useQueryClient();
    const pairingForm = useRef<FormActionRef>(null);
    const [busy, setBusy] = useState<"pair" | "reconnect" | "disconnect" | "tunnel">();
    const [failure, setFailure] = useState<string>();
    const [confirmDisconnect, setConfirmDisconnect] = useState(false);

    const { data: status, error, isError } = useQuery<unknown, ErrorResponse, ICloudConnectStatus | null>(
        [CLOUD_STATUS_QUERY],
        { select: cloudStatusOf, refetchInterval: cloudStatusRefetchInterval, refetchOnWindowFocus: false, retry: false },
    );
    const actions = status ? cloudCardActionsOf(status) : undefined;

    // The instance name's suggestion needs the tenants only while the form shows; the app bar's
    // tenant switcher holds the same query, so this is normally answered from the cache.
    const tenants = useContent<ICloudCardTenant>(actions?.pair ? "/content/system/tenants" : undefined);
    const suggestion = suggestedInstanceName(tenants.data?.data, window.location.hostname);
    const pairingValues = useMemo<IValues>(() => ({ _hid: "", code: "", label: suggestion }), [suggestion]);

    // Every action answers the new state. A poll that set out before the action would land after it
    // with the old one, so it is called off first.
    const settle = useCallback(async (next: ICloudConnectStatus) => {
        await queryClient.cancelQueries([CLOUD_STATUS_QUERY]);
        queryClient.setQueryData([CLOUD_STATUS_QUERY], next);
    }, [queryClient]);

    const submitPairing = useCallback(async (values: IValues) => {
        const request: ICloudConnectClaimRequest = {
            code: String(values.code ?? "").trim(),
            label: String(values.label ?? "").trim(),
        };
        try {
            const { data } = await Axios.post<ICloudConnectStatus>(`${Config.backend_uri}/cloud/claim`, request);
            await settle(data);
        } catch (e) {
            setFailure(messageOf(e, t("Pairing failed")));
        }
    }, [settle, t]);

    const pair = () => {
        const form = pairingForm.current;
        if (!form) {
            return;
        }
        setBusy("pair");
        setFailure(undefined);
        // The form validates first; the callback comes after a refused validation or the request.
        form.saved(() => setBusy(undefined));
    };

    const reconnect = async () => {
        setBusy("reconnect");
        setFailure(undefined);
        try {
            const { data } = await Axios.post<ICloudConnectStatus>(`${Config.backend_uri}/cloud/reconnect`);
            await settle(data);
        } catch (e) {
            setFailure(messageOf(e, t("Reconnect failed")));
        } finally {
            setBusy(undefined);
        }
    };

    // The switch saves at once; the form answers with all its values on every change, so only a real
    // change of the switch goes out.
    const tunnelEnabled = status?.tunnel.enabled ?? true;
    const tunnelValues = useMemo<IValues>(() => ({ _hid: "", enabled: tunnelEnabled }), [tunnelEnabled]);
    const switchTunnel = useCallback(async (values: IValues) => {
        const enabled = values.enabled === true;
        if (enabled === tunnelEnabled) {
            return;
        }
        setBusy("tunnel");
        setFailure(undefined);
        try {
            const request: ICloudConnectTunnelRequest = { enabled };
            const { data } = await Axios.put<ICloudConnectStatus>(`${Config.backend_uri}/cloud/tunnel`, request);
            await settle(data);
        } catch (e) {
            setFailure(messageOf(e, t("Switching the tunnel failed")));
        } finally {
            setBusy(undefined);
        }
    }, [settle, t, tunnelEnabled]);

    const disconnect = async () => {
        setConfirmDisconnect(false);
        setBusy("disconnect");
        setFailure(undefined);
        try {
            const { data } = await Axios.delete<ICloudConnectStatus>(`${Config.backend_uri}/cloud/claim`);
            await settle(data);
        } catch (e) {
            setFailure(messageOf(e, t("Disconnect failed")));
        } finally {
            setBusy(undefined);
        }
    };

    if (!status) {
        // Nothing while loading, nothing where Cloud Connect is off (404, or the web app's own page
        // answering the unknown path); one quiet line when the state cannot be read.
        if (isError && !isNotFoundError(error)) {
            return (
                <Typography variant="body2" color="text.secondary">
                    {t("The Cloud Connect state is not readable — the permission is missing or the api failed.")}
                </Typography>
            );
        }
        return null;
    }

    const { pairing, tunnel, entitlement } = status;
    const pairingChip = PAIRING_CHIPS[cloudPairingStateOf(status)];
    const tunnelChip = TUNNEL_CHIPS[tunnel.state];
    const entitlementChip = ENTITLEMENT_CHIPS[entitlement.state];
    const seats = entitlement.features?.seats;

    return (
        <Card variant="outlined">
            <CardHeader
                title={t("Cloud Connect")}
                action={<Chip size="small" label={t(pairingChip.label)} color={pairingChip.color} />}
                sx={{ "& .MuiCardHeader-action": { alignSelf: "center", m: 0 } }}
            />
            <CardContent>
                {status.problems.length > 0 && (
                    <Box sx={{ display: "flex", flexDirection: "column", gap: 1, mb: 2 }}>
                        {status.problems.map((problem, index) => (
                            <Alert key={index} severity="warning">{problem}</Alert>
                        ))}
                    </Box>
                )}

                {pairing && (
                    <>
                        <Row label={t("Address")}>
                            <Typography variant="body2">{`${pairing.slug}.${CLOUD_PUBLIC_DOMAIN}`}</Typography>
                        </Row>
                        <Row label={t("Account")}>
                            <Typography variant="body2">{pairing.accountName}</Typography>
                        </Row>
                        <Row label={t("Instance name")}>
                            <Typography variant="body2">{pairing.label}</Typography>
                        </Row>
                        <Row label={t("Paired since")}>
                            <ToggleableDate date={new Date(pairing.pairedAt)} variant="body2" />
                        </Row>
                        <Divider sx={{ my: 1.5 }} />

                        {actions?.tunnel && (
                            <Form
                                hid="cloudTunnel"
                                name="cloudTunnel"
                                schema={TUNNEL_SCHEMA}
                                values={tunnelValues}
                                showSaveButton={false}
                                publishContext={false}
                                onChange={switchTunnel}
                            />
                        )}
                        <Row label={t("Connection")}>
                            <Chip size="small" label={t(tunnelChip.label)} color={tunnelChip.color} />
                        </Row>
                        {tunnel.reason && (
                            <Row label={t("Reason")}>
                                <Tooltip title={tunnel.message ?? ""}>
                                    <Typography variant="body2">{t(TUNNEL_REASONS[tunnel.reason] ?? tunnel.reason)}</Typography>
                                </Tooltip>
                            </Row>
                        )}
                        {tunnel.state === "backoff" && tunnel.reconnectAt && (
                            <Row label={t("Next attempt")}>
                                <ToggleableDate date={new Date(tunnel.reconnectAt)} format="HH:mm:ss" variant="body2" />
                            </Row>
                        )}
                        {tunnel.inFlight > 0 && (
                            <Row label={t("Requests in progress")}>
                                <Typography variant="body2">{tunnel.inFlight}</Typography>
                            </Row>
                        )}

                        <Row label={t("Entitlement")}>
                            <Chip size="small" label={t(entitlementChip.label)} color={entitlementChip.color} />
                        </Row>
                        {entitlement.validUntil && (
                            <Row label={t("Valid until")}>
                                <ToggleableDate date={new Date(entitlement.validUntil)} variant="body2" />
                            </Row>
                        )}
                        {entitlement.features && (
                            <Row label={t("Features")}>
                                <FeatureChips features={entitlement.features} />
                            </Row>
                        )}
                        {entitlement.lastError && (
                            <Row label={t("Last refresh error")}>
                                <Typography variant="body2" color="error">{entitlement.lastError}</Typography>
                            </Row>
                        )}
                        {status.activeUsers !== undefined && (
                            <Row label={t("Active users")}>
                                <Typography variant="body2">
                                    {typeof seats === "number"
                                        ? t("$count of $seats", { "$count": status.activeUsers, "$seats": seats })
                                        : status.activeUsers}
                                </Typography>
                            </Row>
                        )}
                        {status.instanceId && (
                            <Row label={t("Instance ID")}>
                                <Typography variant="caption" sx={{ fontFamily: "monospace" }}>{status.instanceId}</Typography>
                            </Row>
                        )}
                    </>
                )}

                {actions?.pair && (tenants.isInitialLoading ? (
                    <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
                        <Skeleton height={56} /><Skeleton height={56} />
                    </Box>
                ) : (
                    <>
                        <Form
                            hid="cloudPairing"
                            name="cloudPairing"
                            schema={PAIRING_SCHEMA}
                            values={pairingValues}
                            actionRef={pairingForm}
                            showSaveButton={false}
                            publishContext={false}
                            onSubmit={submitPairing}
                        />
                        <Box sx={{ mt: 1 }}>
                            <LoadingButton
                                size="small"
                                variant="contained"
                                startIcon={<LinkIcon />}
                                loading={busy === "pair"}
                                disabled={busy !== undefined}
                                onClick={pair}
                            >
                                {t("Pair")}
                            </LoadingButton>
                        </Box>
                        <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 1 }}>
                            {t("herp Cloud receives the number of active users of this installation with every refresh.")}
                        </Typography>
                    </>
                ))}

                {(actions?.reconnect || actions?.disconnect) && (
                    <Box sx={{ display: "flex", gap: 1.5, mt: 2 }}>
                        {actions.reconnect && (
                            <LoadingButton
                                size="small"
                                variant="outlined"
                                startIcon={<CloudSyncIcon />}
                                loading={busy === "reconnect"}
                                disabled={busy !== undefined}
                                onClick={reconnect}
                            >
                                {t("Reconnect")}
                            </LoadingButton>
                        )}
                        {actions.disconnect && (
                            <LoadingButton
                                size="small"
                                color="error"
                                startIcon={<CloudOffIcon />}
                                loading={busy === "disconnect"}
                                disabled={busy !== undefined}
                                onClick={() => setConfirmDisconnect(true)}
                            >
                                {t("Disconnect")}
                            </LoadingButton>
                        )}
                    </Box>
                )}

                {failure && (
                    <Alert severity="error" onClose={() => setFailure(undefined)} className={outer.mt2}>
                        {failure}
                    </Alert>
                )}
            </CardContent>

            <Dialog open={confirmDisconnect} onClose={() => setConfirmDisconnect(false)} maxWidth="xs">
                <DialogTitle>{t("Disconnect from herp Cloud?")}</DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        {t("This installation will no longer be reachable through herp Cloud. Pairing it again takes a new code from the console.")}
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setConfirmDisconnect(false)}>{t("Cancel")}</Button>
                    <Button color="error" variant="contained" disabled={busy !== undefined} onClick={disconnect}>{t("Disconnect")}</Button>
                </DialogActions>
            </Dialog>
        </Card>
    );
};

export default SystemCloudCard;
