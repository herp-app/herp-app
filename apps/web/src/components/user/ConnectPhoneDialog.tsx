import type { IPairingStatus, IPairingTokenRequest, IPairingTokenResponse } from "herp-core";
import type { ISchema, IValues } from "herp-types";
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle } from "herp-ui";
import type { FormActionRef } from "../forms/FormAction";
import type { IFormOverrides } from "../forms/FormInterfaces";
import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { Box, Skeleton, Typography } from "@mui/material";
import { FormValidationModes } from "herp-types";
import Config from "../../Config";
import Form from "../forms/Form";
import T, { t as translateText } from "../translation/Translation";
import generateTemporaryHid from "../../utils/generateTemporaryHid";
import { buildConnectionString, checkConnection } from "./connectionString";
import outer from "../../ui/spacing/outerSpacing.module.css";

/**
 * @file "Connect phone" dialog: re-enter the password, mint a one-time pairing token, show it with
 * the instance's connection settings as a QR code (with countdown), poll until the phone consumed
 * it and show the device, and cancel the token when the dialog closes. Refuses to show a code the
 * phone would reject (misconfigured `app.mobile`).
 */

// The QR renderer is only needed once someone opens this dialog.
const QRCodeSVG = React.lazy(() => import("qrcode.react").then((module) => ({ default: module.QRCodeSVG })));

const PAIRING_TOKEN_URL = `${Config.backend_uri}/users/pairing-token`;
const POLL_INTERVAL_MS = 2000;
const QR_SIZE = 240;

const passwordFormHid = generateTemporaryHid("Form");

const passwordSchema: ISchema = {
    password: {
        _hid: generateTemporaryHid("Field__password"),
        type: "field",
        fieldType: "password",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: "password",
        label: "Password",
    },
};

const passwordOverrides: IFormOverrides = {
    props: { TextField: { autoFocus: true, autoComplete: "current-password" } },
};

type Step =
    | { kind: "confirm" }
    | { kind: "code"; payload: string; expiresAt: number; insecure: boolean }
    | { kind: "expired" }
    | { kind: "connected"; deviceName?: string };

/** Maps a failed mint to the inline message. The server answers refusals with readableOnUi:false. */
function mintErrorText(error: unknown): string {
    if (axios.isAxiosError(error) && error.response?.status === 403) {
        const reason: unknown = error.response.data?.reason;
        if (reason === "password") {
            return "The password is incorrect.";
        }
        if (reason === "credential") {
            return "A phone can only be connected from a browser session that was signed in with a password.";
        }
    }
    return "The code could not be created. Please try again.";
}

type Props = {
    onClose: () => void;
};

/**
 * Connects a phone to the signed-in account. The user re-enters the password, the browser mints a
 * short-lived one-time pairing token and shows it with the instance's connection settings as a QR
 * code. While the code is shown the dialog polls the token status and reports the device that used it.
 * Closing the dialog cancels a code that no phone has used yet.
 */
export default function ConnectPhoneDialog(props: Props) {
    const { onClose } = props;
    const actionRef = useRef<FormActionRef>(null);
    const [step, setStep] = useState<Step>({ kind: "confirm" });
    const [error, setError] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [remaining, setRemaining] = useState(0);
    // Whether a minted token may still be pending on the server and must be cancelled on close.
    const pendingRef = useRef(false);
    // Whether the dialog is still shown; a mint answering after close must cancel its own code.
    const mountedRef = useRef(true);

    // Cancel a pending code when the dialog goes away (closed, or unmounted with the menu).
    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            if (pendingRef.current) {
                pendingRef.current = false;
                axios.delete(PAIRING_TOKEN_URL).catch(() => undefined);
            }
        };
    }, []);

    // Countdown until the code expires. There is no automatic re-mint: a new code needs the password again.
    // At 0 the server is asked once more, so a phone that paired in the last seconds still shows as connected.
    useEffect(() => {
        if (step.kind !== "code") {
            return;
        }
        const { expiresAt } = step;
        const controller = new AbortController();
        let id = 0;
        const finalCheck = async () => {
            let status: IPairingStatus["status"] | undefined;
            try {
                const response = await axios.get<IPairingStatus>(PAIRING_TOKEN_URL, { signal: controller.signal });
                status = response.data.status;
                if (!controller.signal.aborted && response.data.status === "consumed") {
                    pendingRef.current = false;
                    setStep({ kind: "connected", deviceName: response.data.deviceName });
                    return;
                }
            } catch {
                // Unknown status: the code is over either way, a pending one is cancelled on close.
            }
            if (!controller.signal.aborted) {
                if (status === "none") {
                    pendingRef.current = false;
                }
                setStep({ kind: "expired" });
            }
        };
        const tick = () => {
            const left = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
            setRemaining(left);
            if (left === 0) {
                window.clearInterval(id);
                void finalCheck();
            }
        };
        id = window.setInterval(tick, 1000);
        tick();
        return () => {
            controller.abort();
            window.clearInterval(id);
        };
    }, [step]);

    // Poll the token status while the code is shown.
    useEffect(() => {
        if (step.kind !== "code") {
            return;
        }
        const controller = new AbortController();
        let inFlight = false;
        const poll = async () => {
            if (inFlight) {
                return;
            }
            inFlight = true;
            try {
                const response = await axios.get<IPairingStatus>(PAIRING_TOKEN_URL, { signal: controller.signal });
                if (controller.signal.aborted) {
                    return;
                }
                if (response.data.status === "consumed") {
                    pendingRef.current = false;
                    setStep({ kind: "connected", deviceName: response.data.deviceName });
                } else if (response.data.status === "none") {
                    // The code is gone on the server (expired, replaced or the api restarted).
                    pendingRef.current = false;
                    setStep({ kind: "expired" });
                }
            } catch {
                // A failed poll is not the end of the pairing: the next tick tries again.
            } finally {
                inFlight = false;
            }
        };
        const id = window.setInterval(poll, POLL_INTERVAL_MS);
        return () => {
            controller.abort();
            window.clearInterval(id);
        };
    }, [step]);

    const mint = useCallback(async (values: IValues) => {
        const password = typeof values.password === "string" ? values.password : "";
        setError(null);
        let response: IPairingTokenResponse;
        try {
            const body: IPairingTokenRequest = { password };
            response = (await axios.post<IPairingTokenResponse>(PAIRING_TOKEN_URL, body)).data;
        } catch (e: unknown) {
            if (mountedRef.current) {
                setError(mintErrorText(e));
            }
            throw e;
        }
        if (!mountedRef.current) {
            // Closed while the code was being created: nobody will scan it, so cancel it right away.
            axios.delete(PAIRING_TOKEN_URL).catch(() => undefined);
            return;
        }
        const { token, expiresIn, settings } = response;
        const connection = buildConnectionString(settings, token, window.location, Config.backend_uri);
        const check = checkConnection(connection);
        if (!check.ok) {
            // The phone would refuse every such code: cancel it and name the settings instead.
            axios.delete(PAIRING_TOKEN_URL).catch(() => undefined);
            setError(check.error);
            throw new Error(check.error);
        }
        pendingRef.current = true;
        setStep({ kind: "code", payload: JSON.stringify(connection), expiresAt: Date.now() + expiresIn * 1000, insecure: check.insecure });
    }, []);

    const submit = useCallback(() => {
        setSubmitting(true);
        actionRef.current?.saved(() => setSubmitting(false));
    }, []);

    const handleFormSubmit = useCallback((event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        submit();
    }, [submit]);

    const newCode = useCallback(() => {
        setError(null);
        setStep({ kind: "confirm" });
    }, []);

    return (
        <Dialog open={true} onClose={onClose} maxWidth="xs" fullWidth closeText={translateText("Close")}>
            <DialogTitle><T>Connect phone</T></DialogTitle>
            <DialogContent>
                {step.kind === "confirm" && <>
                    <Typography variant="body2" sx={{ color: "text.secondary" }}>
                        <T>Enter your password to show a code that connects your phone to your account.</T>
                    </Typography>
                    {/* A native form so Enter submits; the herp <Form> renders no <form> element itself. */}
                    <Box component="form" noValidate onSubmit={handleFormSubmit}>
                        <Form
                            hid={passwordFormHid}
                            name="connectPhonePassword"
                            schema={passwordSchema}
                            values={{ _hid: "" }}
                            actionRef={actionRef}
                            showSaveButton={false}
                            publishContext={false}
                            overrides={passwordOverrides}
                            configuration={{ mode: FormValidationModes.create }}
                            onSubmit={mint}
                        />
                    </Box>
                    {error && <Alert severity="error" className={outer.mt1}><T>{error}</T></Alert>}
                </>}

                {step.kind === "code" && (
                    <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
                        <Typography variant="body2" sx={{ color: "text.secondary", alignSelf: "stretch" }}>
                            <T>Scan this code with the herp app on your phone.</T>
                        </Typography>
                        {/* Always dark on white with a quiet zone, so the code also scans in dark mode. */}
                        <Box sx={{ bgcolor: "#ffffff", borderRadius: 1, lineHeight: 0 }}>
                            <Suspense fallback={<Skeleton variant="rectangular" width={QR_SIZE} height={QR_SIZE} />}>
                                <QRCodeSVG
                                    value={step.payload}
                                    size={QR_SIZE}
                                    level="M"
                                    marginSize={4}
                                    bgColor="#ffffff"
                                    fgColor="#000000"
                                />
                            </Suspense>
                        </Box>
                        <Typography variant="caption" sx={{ color: "text.secondary" }}>
                            <T replace={{ "%seconds%": remaining }}>The code expires in %seconds% s.</T>
                        </Typography>
                        {step.insecure && (
                            <Alert severity="warning" className={outer.stretch}>
                                <T>This code uses http. Only development builds of the app accept it; set app.mobile.localUrl to an https address.</T>
                            </Alert>
                        )}
                    </Box>
                )}

                {step.kind === "expired" && (
                    <Alert severity="info"><T>The code is no longer valid.</T></Alert>
                )}

                {step.kind === "connected" && <>
                    <Alert severity="success">
                        <T replace={{ "%device%": step.deviceName ?? "" }}>Connected: %device%</T>
                    </Alert>
                    <Typography variant="body2" sx={{ color: "text.secondary", mt: 2 }}>
                        <T>If this was not your phone, sign it out under Devices.</T>
                    </Typography>
                </>}
            </DialogContent>
            <DialogActions>
                {step.kind === "confirm" && <>
                    <Button onClick={onClose}><T>Cancel</T></Button>
                    <Button variant="contained" onClick={submit} disabled={submitting}><T>Show code</T></Button>
                </>}
                {step.kind === "code" && (
                    <Button onClick={onClose}><T>Cancel</T></Button>
                )}
                {step.kind === "expired" && <>
                    <Button onClick={onClose}><T>Cancel</T></Button>
                    <Button variant="contained" onClick={newCode}><T>New code</T></Button>
                </>}
                {step.kind === "connected" && (
                    <Button variant="contained" onClick={onClose}><T>Done</T></Button>
                )}
            </DialogActions>
        </Dialog>
    );
}
