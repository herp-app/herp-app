import type { ISchema, IValues } from "herp-types";
import { Button } from "herp-ui";
import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Axios from "axios";
import { Box, Skeleton, Typography } from "@mui/material";
import Config from "../../../Config";
import Form from "../../../components/forms/Form";
import type { FormActionRef } from "../../../components/forms/FormAction";
import generateTemporaryHid from "../../../utils/generateTemporaryHid";
import { AdminCard, EmptyLine } from "./AdminCard";
import { useT } from "../../../components/translation/Translation";

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

interface IRole { _hid: string; title?: string; roleType?: string }
interface IRoleList { data: IRole[] }

/**
 * Broadcast a notification to every user in a chosen role. Uses a hard-coded
 * herp `<Form>` (per the input rule) whose role field is an enumeration built at
 * runtime from the real roles (personal per-user roles excluded). Submitting
 * POSTs to /notifications, which fans out to all users in the target role.
 */
export default function AdminBroadcastCard() {
    const t = useT();
    const actionRef = useRef<FormActionRef>(null);
    const [sent, setSent] = useState(false);
    const [resetSignal, setResetSignal] = useState(0);

    const { data: rolesData, isLoading } = useQuery<IRoleList>(
        ["/content/system/roles"],
        { staleTime: 60_000, retry: false, refetchOnWindowFocus: false },
    );
    // Exclude personal (per-user) roles — a broadcast targets a shared role.
    const roles = (rolesData?.data ?? []).filter((r) => r.roleType !== "user");

    const roleItems = useMemo<Record<string, string>>(() => {
        const items: Record<string, string> = {};
        for (const role of roles) items[String(role._hid)] = role.title || String(role._hid);
        return items;
    }, [roles]);

    const schema = useMemo<ISchema>(() => ({
        recipientRole: {
            _hid: generateTemporaryHid("Field__enumeration"),
            type: "field", fieldType: "enumeration", bundle: BUNDLE,
            name: "recipientRole", label: "Recipients (role)",
            items: roleItems,
        } as unknown as ISchema[string],
        title: {
            _hid: generateTemporaryHid("Field__string"),
            type: "field", fieldType: "string", bundle: BUNDLE,
            name: "title", label: "Title", optional: true,
        } as unknown as ISchema[string],
        message: {
            _hid: generateTemporaryHid("Field__string"),
            type: "field", fieldType: "string", bundle: BUNDLE,
            name: "message", label: "Message",
        } as unknown as ISchema[string],
        severity: {
            _hid: generateTemporaryHid("Field__enumeration"),
            type: "field", fieldType: "enumeration", bundle: BUNDLE,
            name: "severity", label: "Severity",
            items: { info: "Info", success: "Success", warning: "Warning", error: "Error" },
        } as unknown as ISchema[string],
    }), [roleItems]);

    const initialValues = useMemo<IValues>(() => ({
        _hid: "__adminBroadcast__" as unknown as IValues["_hid"],
        recipientRole: "",
        title: "",
        message: "",
        severity: "info",
    } as unknown as IValues), []);

    return (
        <AdminCard title={t("Broadcast a notification")} icon="campaign">
            {isLoading ? (
                <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
                    <Skeleton height={40} /><Skeleton height={40} /><Skeleton height={40} />
                </Box>
            ) : roles.length === 0 ? (
                <EmptyLine text="No roles available to notify." />
            ) : (
                <>
                    <Form
                        key={resetSignal}
                        hid={"adminBroadcast"}
                        name="adminBroadcast"
                        schema={schema}
                        values={initialValues}
                        actionRef={actionRef}
                        showSaveButton={false}
                        publishContext={false}
                        resetSignal={resetSignal}
                        onSubmit={async (values) => {
                            const recipientRole = String(values.recipientRole ?? "");
                            const message = typeof values.message === "string" ? values.message.trim() : "";
                            if (!recipientRole || !message) return;
                            await Axios.post(`${Config.backend_uri}/notifications`, {
                                recipientRole,
                                message,
                                severity: values.severity || "info",
                                ...(typeof values.title === "string" && values.title ? { title: values.title } : {}),
                            }, { withCredentials: true });
                            setSent(true);
                            setResetSignal((s) => s + 1);
                        }}
                    />
                    <Box sx={{ display: "flex", alignItems: "center", gap: 2, mt: 1 }}>
                        <Button variant="contained" size="small" startIcon={undefined} onClick={() => { setSent(false); actionRef.current?.saved(); }}>
                            {t("Send")}
                        </Button>
                        {sent && <Typography variant="caption" color="success.main">{t("Notification sent.")}</Typography>}
                    </Box>
                </>
            )}
        </AdminCard>
    );
}
