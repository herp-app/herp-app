import type { IBulkDryRunResult, IBulkOperationRun, IBulkOperationStartResponse, ISchema } from "herp-types";
import { useCallback, useEffect, useState } from "react";
import Axios from "axios";
import { Alert, Box, Button, CircularProgress, Stack, Step, StepLabel, Stepper, Typography } from "@mui/material";
import { LoadingButton } from "@mui/lab";
import { useAtomValue, useSetAtom } from "jotai";
import Config from "../../Config";
import useConfiguration from "../../utils/useConfiguration";
import { Modal } from "../../app/modal/Modal";
import { useT } from "../translation/Translation";
import { useSystemLogMessage } from "../systemLogMessages/SystemLogMessagesContext";
import { randomId } from "../systemLogMessages/utils";
import { closeViewSelectionAtom, viewConfigAtom, viewRequestPathAtom, viewSelectedAtom } from "../views/ViewContext";
import { useBulkSchema } from "./useBulkSchema";
import BulkOperationsEditor, { createBulkOperationRow, isBulkOperationRowComplete, toBulkFieldOperations, type BulkOperationRow } from "./BulkOperationsEditor";
import BulkOperationPreview from "./BulkOperationPreview";
import BulkOperationProgress from "./BulkOperationProgress";

const STEPS = ["Operations", "Preview", "Apply"];
const SAMPLE = 10;

type Props = {
    open: boolean;
    onClose: () => void;
};

function errorMessage(e: unknown): string {
    return Axios.isAxiosError(e)
        ? ((e.response?.data as { message?: string })?.message ?? e.message)
        : e instanceof Error ? e.message : String(e);
}

/**
 * The system bulk operation "Set values of selected entries": operations →
 * preview (dry run on a sample) → apply with live progress. Reads the host
 * view's selection and request path from the surrounding ViewProvider scope.
 */
export default function BulkOperationModal({ open, onClose }: Props) {
    const t = useT();
    const { addMessage } = useSystemLogMessage();
    const view = useAtomValue(viewConfigAtom);
    const requestPath = useAtomValue(viewRequestPathAtom);
    const selected = useAtomValue(viewSelectedAtom);
    const closeSelection = useSetAtom(closeViewSelectionAtom);

    const [step, setStep] = useState(0);
    const [rows, setRows] = useState<BulkOperationRow[]>([createBulkOperationRow()]);
    const [preview, setPreview] = useState<IBulkDryRunResult>();
    const [previewError, setPreviewError] = useState<string>();
    const [previewing, setPreviewing] = useState(false);
    const [runId, setRunId] = useState<string>();
    const [starting, setStarting] = useState(false);
    const [running, setRunning] = useState(false);

    const { data: bulkSchema, isFetching: schemaLoading, isError: schemaError } = useConfiguration<ISchema>(
        open && requestPath ? `/${requestPath}/bulk-schema` : undefined,
    );
    const schema = useBulkSchema(bulkSchema);

    // Fresh wizard on every open.
    useEffect(() => {
        if (open) {
            setStep(0);
            setRows([createBulkOperationRow()]);
            setPreview(undefined);
            setPreviewError(undefined);
            setRunId(undefined);
            setRunning(false);
        }
    }, [open]);

    const operations = toBulkFieldOperations(rows);
    const canPreview = rows.length > 0 && rows.every(isBulkOperationRowComplete) && selected.length > 0;

    const runPreview = async () => {
        if (!requestPath) return;
        setStep(1);
        setPreviewing(true);
        setPreviewError(undefined);
        try {
            const response = await Axios.post<IBulkDryRunResult>(`${Config.backend_uri}/${requestPath}/bulk`, {
                hids: selected, operations, dryRun: true, sample: SAMPLE,
            });
            setPreview(response.data);
        } catch (e) {
            setPreviewError(errorMessage(e));
        } finally {
            setPreviewing(false);
        }
    };

    const apply = async () => {
        if (!requestPath) return;
        setStarting(true);
        try {
            const response = await Axios.post<IBulkOperationStartResponse>(`${Config.backend_uri}/${requestPath}/bulk`, {
                hids: selected, operations, dryRun: false,
            });
            setRunId(response.data.runId);
            setRunning(true);
            setStep(2);
        } catch (e) {
            addMessage({
                id: randomId(),
                title: t("Bulk operation"),
                message: errorMessage(e),
                category: "data",
                variant: "error",
                readableOnUi: true,
                source: "client",
                timestamp: new Date().toISOString(),
            });
        } finally {
            setStarting(false);
        }
    };

    const onFinished = useCallback((run: IBulkOperationRun) => {
        setRunning(false);
        addMessage({
            id: randomId(),
            title: t(view?.label ?? "Bulk operation"),
            message: run.failed > 0
                ? t("Bulk operation finished: $done changed, $failed failed", { "$done": run.done, "$failed": run.failed })
                : t("Bulk operation finished: $done entries changed", { "$done": run.done }),
            category: "data",
            variant: run.status === "failed" ? "error" : run.failed > 0 ? "warning" : "success",
            readableOnUi: true,
            source: "client",
            timestamp: new Date().toISOString(),
        });
    }, [addMessage, t, view]);

    const close = () => {
        // A finished run leaves selection mode — the entries changed, the
        // selection served its purpose.
        if (runId && !running) {
            closeSelection();
        }
        onClose();
    };

    return <Modal
        open={open}
        label={t("Set values of selected entries")}
        size="lg"
        onClose={close}
        closeOnBackdrop={false}
        canClose={() => !running}
        showApply={false}
    >
        <Box sx={{ p: 2, display: "flex", flexDirection: "column", gap: 2, height: "100%", overflow: "auto" }}>
            <Stepper activeStep={step}>
                {STEPS.map(label => <Step key={label}><StepLabel>{t(label)}</StepLabel></Step>)}
            </Stepper>

            <Typography variant="body2" color="text.secondary">
                {t("$count selected entries of $entity", { "$count": selected.length, "$entity": t(view?.entity?.label ?? "") })}
            </Typography>

            {step === 0 && <Stack spacing={2}>
                {schemaLoading && <Box sx={{ display: "flex", justifyContent: "center", py: 3 }}><CircularProgress /></Box>}
                {schemaError && <Alert severity="error">{t("The bulk operations of this entity could not be loaded.")}</Alert>}
                {bulkSchema && <BulkOperationsEditor schema={schema} rows={rows} onChange={setRows} />}
                <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
                    <Button variant="contained" disabled={!canPreview} onClick={runPreview}>{t("Next")}</Button>
                </Box>
            </Stack>}

            {step === 1 && <Stack spacing={2}>
                {previewing && <Box sx={{ display: "flex", justifyContent: "center", py: 3 }}><CircularProgress /></Box>}
                {previewError && <Alert severity="error">{previewError}</Alert>}
                {!previewing && preview && view && <BulkOperationPreview view={view} operations={operations} result={preview} />}
                <Box sx={{ display: "flex", justifyContent: "space-between", gap: 1 }}>
                    <Button onClick={() => setStep(0)}>{t("Back")}</Button>
                    <LoadingButton
                        variant="contained"
                        color="warning"
                        loading={starting}
                        disabled={previewing || !preview || preview.length === 0}
                        onClick={apply}
                    >
                        {t("Apply permanently")}
                    </LoadingButton>
                </Box>
            </Stack>}

            {step === 2 && runId && <Stack spacing={2}>
                <BulkOperationProgress runId={runId} onFinished={onFinished} />
                {!running && <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
                    <Button variant="contained" onClick={close}>{t("Close")}</Button>
                </Box>}
            </Stack>}
        </Box>
    </Modal>;
}
