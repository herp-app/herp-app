import type { BulkOperationAction, IBulkDryRunResult, IBulkOperationRun, IBulkOperationStartResponse, ISchema } from "herp-types";
import { Alert, CircularProgress } from "herp-ui";
import { useCallback, useEffect, useState } from "react";
import Axios from "axios";
import { Box, Button, Stack, Step, StepLabel, Stepper, Typography } from "@mui/material";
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

const SAMPLE = 10;

type Phase = "operations" | "preview" | "apply";

/** The wizard steps per action — a delete has nothing to configure. */
const STEPS: Record<BulkOperationAction, Array<{ phase: Phase; label: string }>> = {
    update: [{ phase: "operations", label: "Operations" }, { phase: "preview", label: "Preview" }, { phase: "apply", label: "Apply" }],
    delete: [{ phase: "preview", label: "Preview" }, { phase: "apply", label: "Apply" }],
};

type Props = {
    open: boolean;
    /** `update` = "Set values of selected entries", `delete` = "Delete selected entries". */
    action: BulkOperationAction;
    onClose: () => void;
};

function errorMessage(e: unknown): string {
    return Axios.isAxiosError(e)
        ? ((e.response?.data as { message?: string })?.message ?? e.message)
        : e instanceof Error ? e.message : String(e);
}

/**
 * The system bulk operations: "Set values of selected entries" (operations →
 * preview → apply) and "Delete selected entries" (preview → apply), the
 * preview being a dry run on a sample and the apply a server run with live
 * progress. Reads the host view's selection and request path from the
 * surrounding ViewProvider scope.
 */
export default function BulkOperationModal({ open, action, onClose }: Props) {
    const t = useT();
    const { addMessage } = useSystemLogMessage();
    const view = useAtomValue(viewConfigAtom);
    const requestPath = useAtomValue(viewRequestPathAtom);
    const selected = useAtomValue(viewSelectedAtom);
    const closeSelection = useSetAtom(closeViewSelectionAtom);
    const deleting = action === "delete";
    const steps = STEPS[action];

    const [phase, setPhase] = useState<Phase>(steps[0].phase);
    const [rows, setRows] = useState<BulkOperationRow[]>([createBulkOperationRow()]);
    const [preview, setPreview] = useState<IBulkDryRunResult>();
    const [previewError, setPreviewError] = useState<string>();
    const [previewing, setPreviewing] = useState(false);
    const [runId, setRunId] = useState<string>();
    const [starting, setStarting] = useState(false);
    const [running, setRunning] = useState(false);

    const { data: bulkSchema, isFetching: schemaLoading, isError: schemaError } = useConfiguration<ISchema>(
        open && !deleting && requestPath ? `/${requestPath}/bulk-schema` : undefined,
    );
    const schema = useBulkSchema(bulkSchema);

    const operations = toBulkFieldOperations(rows);
    const canPreview = deleting || (rows.length > 0 && rows.every(isBulkOperationRowComplete) && selected.length > 0);

    const runPreview = async (previewOperations = operations) => {
        if (!requestPath) return;
        setPhase("preview");
        setPreviewing(true);
        setPreviewError(undefined);
        try {
            const response = await Axios.post<IBulkDryRunResult>(`${Config.backend_uri}/${requestPath}/bulk`, {
                action, hids: selected, dryRun: true, sample: SAMPLE,
                ...(deleting ? {} : { operations: previewOperations }),
            });
            setPreview(response.data);
        } catch (e) {
            setPreviewError(errorMessage(e));
        } finally {
            setPreviewing(false);
        }
    };

    // Fresh wizard on every open; a delete has nothing to configure and
    // previews right away.
    useEffect(() => {
        if (open) {
            setPhase(steps[0].phase);
            setRows([createBulkOperationRow()]);
            setPreview(undefined);
            setPreviewError(undefined);
            setRunId(undefined);
            setRunning(false);
            if (action === "delete") {
                runPreview([]);
            }
        }
        // runPreview closes over the live selection; the reset is keyed on open/action only.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, action]);

    const apply = async () => {
        if (!requestPath) return;
        setStarting(true);
        try {
            const response = await Axios.post<IBulkOperationStartResponse>(`${Config.backend_uri}/${requestPath}/bulk`, {
                action, hids: selected, dryRun: false,
                ...(deleting ? {} : { operations }),
            });
            setRunId(response.data.runId);
            setRunning(true);
            setPhase("apply");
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
            message: run.action === "delete"
                ? (run.failed > 0
                    ? t("Bulk delete finished: $done deleted, $failed failed", { "$done": run.done, "$failed": run.failed })
                    : t("Bulk delete finished: $done entries deleted", { "$done": run.done }))
                : (run.failed > 0
                    ? t("Bulk operation finished: $done changed, $failed failed", { "$done": run.done, "$failed": run.failed })
                    : t("Bulk operation finished: $done entries changed", { "$done": run.done })),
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
        label={deleting ? t("Delete selected entries") : t("Set values of selected entries")}
        size="lg"
        onClose={close}
        closeOnBackdrop={false}
        canClose={() => !running}
        showApply={false}
    >
        <Box sx={{ p: 2, display: "flex", flexDirection: "column", gap: 2, height: "100%", overflow: "auto" }}>
            <Stepper activeStep={steps.findIndex(step => step.phase === phase)}>
                {steps.map(step => <Step key={step.phase}><StepLabel>{t(step.label)}</StepLabel></Step>)}
            </Stepper>

            <Typography variant="body2" color="text.secondary">
                {t("$count selected entries of $entity", { "$count": selected.length, "$entity": t(view?.entity?.label ?? "") })}
            </Typography>

            {phase === "operations" && <Stack spacing={2}>
                {schemaLoading && <Box sx={{ display: "flex", justifyContent: "center", py: 3 }}><CircularProgress /></Box>}
                {schemaError && <Alert severity="error">{t("The bulk operations of this entity could not be loaded.")}</Alert>}
                {bulkSchema && <BulkOperationsEditor schema={schema} rows={rows} onChange={setRows} />}
                <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
                    <Button variant="contained" disabled={!canPreview} onClick={() => runPreview()}>{t("Next")}</Button>
                </Box>
            </Stack>}

            {phase === "preview" && <Stack spacing={2}>
                {previewing && <Box sx={{ display: "flex", justifyContent: "center", py: 3 }}><CircularProgress /></Box>}
                {previewError && <Alert severity="error">{previewError}</Alert>}
                {!previewing && preview && view && <BulkOperationPreview view={view} action={action} operations={operations} result={preview} />}
                <Box sx={{ display: "flex", justifyContent: "space-between", gap: 1 }}>
                    {deleting
                        ? <Button onClick={close}>{t("Cancel")}</Button>
                        : <Button onClick={() => setPhase("operations")}>{t("Back")}</Button>}
                    <LoadingButton
                        variant="contained"
                        color={deleting ? "error" : "warning"}
                        loading={starting}
                        disabled={previewing || !preview || preview.length === 0}
                        onClick={apply}
                    >
                        {deleting ? t("Delete permanently") : t("Apply permanently")}
                    </LoadingButton>
                </Box>
            </Stack>}

            {phase === "apply" && runId && <Stack spacing={2}>
                <BulkOperationProgress runId={runId} onFinished={onFinished} />
                {!running && <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
                    <Button variant="contained" onClick={close}>{t("Close")}</Button>
                </Box>}
            </Stack>}
        </Box>
    </Modal>;
}
