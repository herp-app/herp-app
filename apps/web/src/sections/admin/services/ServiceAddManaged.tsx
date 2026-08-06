import type { ISchema, IValues } from "herp-types";
import { useEffect, useState } from "react";
import Axios from "axios";
import { Alert, Box, Button, CircularProgress, Stack, Typography } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import ErrorIcon from "@mui/icons-material/Error";
import RadioButtonUncheckedIcon from "@mui/icons-material/RadioButtonUnchecked";
import Config from "../../../Config";
import generateTemporaryHid from "../../../utils/generateTemporaryHid";
import Form from "../../../components/forms/Form";
import { Modal } from "../../../app/modal/Modal";
import { useT } from "../../../components/translation/Translation";

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const ADD_FORM_HID = generateTemporaryHid("Form");
const IMAGE_FIELD_HID = generateTemporaryHid("Field__string");
const POLL_INTERVAL_MS = 2000;

// Hard-coded input schema for the managed-service add form. Only the image / pull path is needed —
// it already carries the registry and image, and the service reports its own name/version via
// self-registration. Per CLAUDE.md all user input goes through <Form>.
const schema: ISchema = {
    image: {
        _hid: IMAGE_FIELD_HID,
        type: "field",
        fieldType: "string",
        bundle: BUNDLE,
        name: "image",
        label: "Image / Pull path",
        description: "Full image reference incl. registry and tag (e.g. ghcr.io/acme/shipping:1.0.0)",
    } as unknown as ISchema[string],
};

type StepStatus = "pending" | "running" | "done" | "error";
type ProvisionStep = { key: string; label: string; status: StepStatus };
type Provisioning = {
    id: string;
    alias: string;
    steps: ProvisionStep[];
    logs: string[];
    overall: "running" | "registered" | "failed";
    serviceId?: string;
};

// Colour-coded step indicator: grey = pending, yellow = running, green = done, red = error.
function StepIcon({ status }: { status: StepStatus }) {
    if (status === "running") {
        return <CircularProgress size={16} color="warning" />;
    }
    if (status === "done") {
        return <CheckCircleIcon color="success" fontSize="small" />;
    }
    if (status === "error") {
        return <ErrorIcon color="error" fontSize="small" />;
    }
    return <RadioButtonUncheckedIcon fontSize="small" sx={{ color: "action.disabled" }} />;
}

/**
 * "Add service" action for the services list. Kicks off a background provisioning (pull → read the
 * package → write the record) and then watches it: a persistent, colour-coded step list on the left
 * and the live log on the right, so the order and any error is visible.
 *
 * Nothing of the service runs during any of this — it is fetched and read, and the container only
 * starts once the operator has reviewed what it brings and installed it. So there is nothing to
 * abort mid-flight and nothing to clean up but the record itself.
 */
export default function ServiceAddManaged({ onAdded }: { onAdded?: () => void }) {
    const t = useT();
    const [open, setOpen] = useState(false);
    const [formKey, setFormKey] = useState(0);
    const [phase, setPhase] = useState<"form" | "provisioning">("form");
    const [provisioningId, setProvisioningId] = useState<string>();
    const [provisioning, setProvisioning] = useState<Provisioning>();
    const [error, setError] = useState<string>();
    const [removing, setRemoving] = useState(false);

    const finish = (refresh: boolean) => {
        setOpen(false);
        setPhase("form");
        setProvisioningId(undefined);
        setProvisioning(undefined);
        setError(undefined);
        setRemoving(false);
        setFormKey((key) => key + 1);
        if (refresh) {
            onAdded?.();
        }
    };

    const messageOf = (e: unknown, fallback: string): string =>
        Axios.isAxiosError(e)
            ? (e.response?.data as { message?: string })?.message ?? e.message
            : e instanceof Error ? e.message : fallback;

    const submit = async (values: IValues) => {
        const image = String((values as { image?: unknown }).image ?? "").trim();
        if (!image) {
            return;
        }
        setError(undefined);
        try {
            const { data } = await Axios.post<{ provisioningId: string; alias: string }>(`${Config.backend_uri}/services/managed`, { image });
            setProvisioning(undefined);
            setProvisioningId(data.provisioningId);
            setPhase("provisioning");
        } catch (e) {
            setError(messageOf(e, "Could not start provisioning"));
        }
    };

    // Poll the provisioning until it leaves the running state.
    useEffect(() => {
        if (phase !== "provisioning" || !provisioningId) {
            return;
        }
        let cancelled = false;
        let timer: ReturnType<typeof setTimeout>;
        // A provisioning the server no longer knows (an api restart drops the in-memory record)
        // answered this poll with errors forever — the dialog spun on "Starting…" for good.
        let failures = 0;

        const poll = async () => {
            try {
                const { data } = await Axios.get<Provisioning>(`${Config.backend_uri}/services/managed/${provisioningId}/status`);
                if (cancelled) {
                    return;
                }
                failures = 0;
                setProvisioning(data);
                if (data.overall !== "running") {
                    return; // reached a terminal state — stop polling
                }
            } catch {
                if (cancelled) {
                    return;
                }
                failures += 1;
                if (failures >= 5) {
                    setError("The provisioning is no longer known — most likely the server restarted. Start the add again.");
                    setPhase("form");
                    return;
                }
            }
            timer = setTimeout(poll, POLL_INTERVAL_MS);
        };

        poll();
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [phase, provisioningId]);

    /** Drop the service again — it was only added, never started. */
    const discard = async () => {
        if (!provisioningId) {
            return;
        }
        setRemoving(true);
        try {
            await Axios.delete(`${Config.backend_uri}/services/managed/${provisioningId}`);
            finish(false);
        } catch (e) {
            setError(messageOf(e, "Could not remove the service"));
            setRemoving(false);
        }
    };

    const overall = provisioning?.overall ?? "running";

    return (
        <>
            <Button size="small" startIcon={<AddIcon />} onClick={() => setOpen(true)}>
                {t("Add service")}
            </Button>

            <Modal open={open} label={t("Add service")} size="lg" onClose={() => finish(overall === "registered")} showApply={false}>
                <Box sx={{ p: 2 }}>
                    {phase === "form" && (
                        <>
                            {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
                            <Form
                                key={formKey}
                                hid={ADD_FORM_HID}
                                name="serviceAddManaged"
                                schema={schema}
                                publishContext={false}
                                values={{ _hid: "", image: "" } as IValues}
                                onSubmit={submit}
                            />
                        </>
                    )}

                    {phase === "provisioning" && (
                        <>
                            <Box sx={{ display: "flex", gap: 3, flexWrap: "wrap" }}>
                                <Box sx={{ minWidth: 260 }}>
                                    <Stack spacing={1.5}>
                                        {(provisioning?.steps ?? [
                                            { key: "pull", label: "Pull image", status: "pending" as StepStatus },
                                            { key: "read", label: "Read the package", status: "pending" as StepStatus },
                                            { key: "record", label: "Add the service", status: "pending" as StepStatus },
                                        ]).map((step) => (
                                            <Box key={step.key} sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                                                <Box sx={{ width: 20, display: "flex", justifyContent: "center" }}>
                                                    <StepIcon status={step.status} />
                                                </Box>
                                                <Typography variant="body2" color={step.status === "pending" ? "text.secondary" : "text.primary"}>
                                                    {t(step.label)}
                                                </Typography>
                                            </Box>
                                        ))}
                                    </Stack>
                                </Box>

                                <Box sx={{ flex: 1, minWidth: 260 }}>
                                    <Typography variant="caption" color="text.secondary">{t("Logs")}</Typography>
                                    <Stack
                                        spacing={0.5}
                                        sx={{
                                            mt: 0.5,
                                            p: 1,
                                            bgcolor: "action.hover",
                                            borderRadius: 1,
                                            maxHeight: 220,
                                            overflow: "auto",
                                        }}
                                    >
                                        {provisioning?.logs.length
                                            ? provisioning.logs.map((line, index) => (
                                                <Typography key={index} variant="body2" sx={{ fontFamily: "monospace", fontSize: 12 }}>
                                                    {line}
                                                </Typography>
                                            ))
                                            : <Typography variant="body2" color="text.secondary" sx={{ fontFamily: "monospace", fontSize: 12 }}>{t("Starting…")}</Typography>}
                                    </Stack>
                                </Box>
                            </Box>

                            <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 1, mt: 3 }}>
                                {overall === "running" && (
                                    <Button onClick={() => finish(false)}>{t("Close")}</Button>
                                )}
                                {overall === "registered" && (
                                    <Button variant="contained" onClick={() => finish(true)}>{t("Review & install")}</Button>
                                )}
                                {overall === "failed" && (
                                    <>
                                        <Button color="warning" disabled={removing} onClick={discard}>{t("Discard")}</Button>
                                        <Button onClick={() => finish(false)}>{t("Close")}</Button>
                                    </>
                                )}
                            </Box>
                        </>
                    )}
                </Box>
            </Modal>
        </>
    );
}
