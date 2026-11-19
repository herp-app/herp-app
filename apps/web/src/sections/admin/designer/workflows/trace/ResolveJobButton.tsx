import type { MouseEvent } from 'react';
import { Dialog, DialogActions, DialogContent, DialogTitle } from "herp-ui";
import { useCallback, useState } from 'react';
import { Button, IconButton, Tooltip, Typography } from '@mui/material';
import TaskAltIcon from '@mui/icons-material/TaskAlt';
import Axios from 'axios';
import Config from '../../../../../Config';
import T, { useT } from '../../../../../components/translation/Translation';
import { useSystemLogMessage } from '../../../../../components/systemLogMessages/SystemLogMessagesContext';
import { clientMessage } from '../../../../../components/systemLogMessages/utils';

/**
 * @file Admin action on a workflow run that left records behind (its undo failed, or it was
 * cancelled or crashed after creating them): after a confirmation it marks those records as
 * checked (`POST /workflows/jobs/:id/resolve`), which unblocks the workflow's once-per-record
 * trigger for that record. Feedback goes to the system log bar; server errors arrive there
 * through the axios interceptor.
 */

export default function ResolveJobButton({ jobId, onResolved, compact = false }: {
    jobId: string;
    /** Called after the request; the caller reloads the job(s). */
    onResolved: () => void;
    /** Icon button (runs list) instead of a text button (trace sidebar). */
    compact?: boolean;
}) {
    const t = useT();
    const { addMessage } = useSystemLogMessage();
    const [confirm, setConfirm] = useState(false);
    const [busy, setBusy] = useState(false);

    const resolve = useCallback(async () => {
        setBusy(true);
        try {
            const { data } = await Axios.post<{ resolved: boolean }>(`${Config.backend_uri}/workflows/jobs/${jobId}/resolve`);
            addMessage(clientMessage({
                title: t('Workflow'),
                message: data.resolved
                    ? t('Marked the run as resolved — the workflow can run again for its record')
                    : t('Nothing to resolve: the run was already resolved'),
                variant: data.resolved ? 'success' : 'info',
            }));
            setConfirm(false);
            onResolved();
        } catch {
            // The interceptor already reported the server's answer.
        } finally {
            setBusy(false);
        }
    }, [addMessage, jobId, onResolved, t]);

    const open = (event: MouseEvent) => {
        event.stopPropagation();
        setConfirm(true);
    };

    return <>
        {compact
            ? <Tooltip title={<T>Resolve: the records this run left behind were checked</T>}>
                <IconButton size="small" edge="end" color="warning" onClick={open}>
                    <TaskAltIcon fontSize="small" />
                </IconButton>
            </Tooltip>
            : <Button size="small" color="warning" variant="outlined" startIcon={<TaskAltIcon />} onClick={open}>
                <T>Resolve</T>
            </Button>}
        {/* Portal clicks still bubble through React: keep them away from the list row. */}
        <Dialog role="alertdialog" open={confirm} onClose={() => setConfirm(false)} onClick={(event) => event.stopPropagation()}>
            <DialogTitle><T>Resolve this run</T></DialogTitle>
            <DialogContent>
                <Typography variant="body2">
                    {t('Records this run created were not undone and may still exist. Check them and clean them up first: once resolved, the workflow can run again for the same record.')}
                </Typography>
            </DialogContent>
            <DialogActions>
                <Button onClick={() => setConfirm(false)}>{t('Cancel')}</Button>
                <Button color="warning" variant="contained" disabled={busy} onClick={() => { void resolve(); }}>{t('Resolve')}</Button>
            </DialogActions>
        </Dialog>
    </>;
}
