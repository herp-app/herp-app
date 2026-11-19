import type { ChipProps } from "@mui/material";
import { Alert } from "herp-ui";
import type { ISecretStoreStatus, SecretKeyringState } from "herp-types";
import { useState } from "react";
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
    Typography,
} from "@mui/material";
import Config from "../../../Config";
import ToggleableDate from "../../../components/dates/ToggleableDate";
import { useT } from "../../../components/translation/Translation";

/**
 * @file The secret store card on the System dashboard (`secrets` slot): the keyring's state, and
 * the recovery kit an administrator downloads once and confirms as kept safe. After the
 * confirmation the core does not hand the kit out again.
 */

const SECRETS_KEY = "/system/secrets";

const STATE_CHIPS: Record<SecretKeyringState, { label: string; color: ChipProps["color"] }> = {
    "unconfigured": { label: "Not configured", color: "default" },
    "none": { label: "No secrets yet", color: "default" },
    "ready": { label: "Ready", color: "success" },
    "key-missing": { label: "Keyring missing", color: "error" },
    "key-mismatch": { label: "Wrong keyring", color: "error" },
};

/** What the state means for the operator, or nothing when there is nothing to do. */
const STATE_TEXTS: Partial<Record<SecretKeyringState, { severity: "info" | "error"; text: string }>> = {
    "unconfigured": { severity: "info", text: "No password or key can be stored: secrets.keyPath is not set in the server config. Set it to a file on its own backed-up volume." },
    "none": { severity: "info", text: "The keyring is made with the first stored secret." },
    "key-missing": { severity: "error", text: "The keyring file cannot be read, so no secret can be read or stored. Put the recovery kit or the keyring backup back at secrets.keyPath." },
    "key-mismatch": { severity: "error", text: "The keyring file holds other keys than this database uses. Put the right keyring back at secrets.keyPath." },
};

const messageOf = (e: unknown, fallback: string): string => {
    if (Axios.isAxiosError(e)) {
        return (e.response?.data as { message?: string })?.message ?? e.message;
    }
    return e instanceof Error ? e.message : fallback;
};

/** Saves a text as a file in the browser. */
function saveAsFile(text: string, fileName: string): void {
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);
}

const SystemSecretsCard = () => {
    const t = useT();
    const queryClient = useQueryClient();
    const [confirming, setConfirming] = useState(false);
    const [busy, setBusy] = useState(false);
    const [failure, setFailure] = useState<string>();

    const { data: status } = useQuery<ISecretStoreStatus>([SECRETS_KEY], { refetchOnWindowFocus: false, retry: false });
    if (!status) {
        return null;
    }

    const chip = STATE_CHIPS[status.state];
    const stateText = STATE_TEXTS[status.state];
    const kitOpen = status.state === "ready" && status.recoveryKit && !status.recoveryConfirmedAt;

    const download = async () => {
        setBusy(true);
        setFailure(undefined);
        try {
            const { data } = await Axios.post<{ kit: string }>(`${Config.backend_uri}/system/secrets/recovery-kit`);
            saveAsFile(data.kit, "herp-secrets-recovery-kit.json");
        } catch (e) {
            setFailure(messageOf(e, "The recovery kit could not be downloaded"));
        } finally {
            setBusy(false);
        }
    };

    const confirm = async () => {
        setBusy(true);
        setFailure(undefined);
        try {
            const { data } = await Axios.post<ISecretStoreStatus>(`${Config.backend_uri}/system/secrets/recovery-kit/confirm`);
            queryClient.setQueryData([SECRETS_KEY], data);
        } catch (e) {
            setFailure(messageOf(e, "The recovery kit could not be confirmed"));
        } finally {
            setBusy(false);
            setConfirming(false);
        }
    };

    return (
        <Card variant="outlined">
            <CardHeader
                title={t("Secrets")}
                action={<Chip size="small" label={t(chip.label)} color={chip.color} />}
                sx={{ "& .MuiCardHeader-action": { alignSelf: "center", m: 0 } }}
            />
            <CardContent>
                <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
                    {stateText && <Alert severity={stateText.severity}>{t(stateText.text)}</Alert>}

                    {status.keyringCreatedAt && (
                        <Typography variant="body2" color="text.secondary">
                            {t("Keyring made")} <ToggleableDate date={new Date(status.keyringCreatedAt)} variant="body2" />
                        </Typography>
                    )}

                    {status.state === "ready" && status.recoveryConfirmedAt && (
                        <Typography variant="body2" color="text.secondary">
                            {t("Recovery kit kept safe since")} <ToggleableDate date={new Date(status.recoveryConfirmedAt)} variant="body2" />
                        </Typography>
                    )}

                    {kitOpen && (
                        <>
                            <Alert severity="warning">
                                {t("The recovery kit is not confirmed. Without it or a keyring backup, a lost keyring makes every stored password unreadable. Download it once, keep it apart from the database backups, then confirm.")}
                            </Alert>
                            <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
                                <Button variant="outlined" disabled={busy} onClick={download}>{t("Download recovery kit")}</Button>
                                <Button disabled={busy} onClick={() => setConfirming(true)}>{t("Confirm kept safe")}</Button>
                            </Box>
                        </>
                    )}

                    {failure && <Alert severity="error">{failure}</Alert>}
                </Box>
            </CardContent>

            <Dialog open={confirming} onClose={() => setConfirming(false)}>
                <DialogTitle>{t("Recovery kit kept safe?")}</DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        {t("After the confirmation the recovery kit cannot be downloaded again. Confirm only when it is stored where you will find it, apart from the database backups.")}
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setConfirming(false)}>{t("Cancel")}</Button>
                    <Button variant="contained" disabled={busy} onClick={confirm}>{t("Confirm")}</Button>
                </DialogActions>
            </Dialog>
        </Card>
    );
};

export default SystemSecretsCard;
