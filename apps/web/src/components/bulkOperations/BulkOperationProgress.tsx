import type { IBulkOperationRun } from "herp-types";
import { useEffect, useRef } from "react";
import { Alert, Box, CircularProgress, LinearProgress, Stack, Typography } from "@mui/material";
import { useSharedDocument } from "../../utils/useSharedDocument";
import { useT } from "../translation/Translation";

type Props = {
    runId: string;
    /** Called once when the run left the running state. */
    onFinished?: (run: IBulkOperationRun) => void;
};

/**
 * Live view of a running bulk operation, fed by the `bulkOperation/<runId>`
 * shared document. Read-only: the server is the only writer. Joining after
 * the run started loses nothing — the document carries cumulative counts.
 */
export default function BulkOperationProgress({ runId, onFinished }: Props) {
    const t = useT();
    const { document } = useSharedDocument<IBulkOperationRun>({
        namespace: `/bulkOperation/${runId}`,
        enabled: !!runId,
    });
    const finishedRef = useRef(false);

    useEffect(() => {
        if (document?.status && document.status !== "running" && !finishedRef.current) {
            finishedRef.current = true;
            onFinished?.(document);
        }
    }, [document, onFinished]);

    if (!document?.status) {
        return <Stack alignItems="center" spacing={2} sx={{ py: 3 }}>
            <CircularProgress />
            <Typography>{t("Starting…")}</Typography>
        </Stack>;
    }

    const { total, done, failed, status, errors } = document;
    const deleting = document.action === "delete";
    const processed = done + failed;
    const percent = total > 0 ? Math.round((processed / total) * 100) : 100;

    return <Stack spacing={2}>
        <Box>
            <LinearProgress variant="determinate" value={percent} color={failed > 0 ? "warning" : "primary"} sx={{ height: 10, borderRadius: 1 }} />
            <Typography variant="body2" sx={{ mt: 1 }}>
                {deleting
                    ? t("$done of $total entries deleted", { "$done": done, "$total": total })
                    : t("$done of $total entries changed", { "$done": done, "$total": total })}
                {failed > 0 ? ` · ${t("$failed failed", { "$failed": failed })}` : ""}
            </Typography>
        </Box>

        {status === "done" && failed === 0 && <Alert severity="success">{deleting ? t("All entries were deleted.") : t("All entries were changed.")}</Alert>}
        {status === "done" && failed > 0 && <Alert severity="warning">
            {deleting
                ? t("Finished — $failed entries could not be deleted.", { "$failed": failed })
                : t("Finished — $failed entries could not be changed.", { "$failed": failed })}
        </Alert>}
        {status === "failed" && <Alert severity="error">{document.error ?? t("The bulk operation failed.")}</Alert>}

        {errors.length > 0 && <Box sx={{ maxHeight: 240, overflow: "auto" }}>
            <Box component="ul" sx={{ m: 0, pl: 2 }}>
                {errors.map(error => <li key={error.hid}>
                    <Typography variant="caption">{error.hid}{error.field ? ` · ${error.field}` : ""}: {t(error.message)}</Typography>
                </li>)}
            </Box>
        </Box>}
    </Stack>;
}
