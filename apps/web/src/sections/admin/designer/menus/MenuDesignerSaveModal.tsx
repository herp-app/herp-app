import {
    Box, Button, Dialog, DialogActions, DialogContent, DialogTitle,
    IconButton, LinearProgress, Typography,
} from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ErrorIcon from '@mui/icons-material/Error';
import HourglassEmptyIcon from '@mui/icons-material/HourglassEmpty';
import CloseIcon from '@mui/icons-material/Close';
import { useEffect, useRef } from 'react';
import T from '../../../../components/translation/Translation';
import type { SaveGroupState, SaveState } from './useMenuDesignerSave';

/**
 * Save dialog for the MenuDesigner. Mirrors the visual structure of
 * `DesignerSaveModal` (used by Form / Display / Dashboard designers) but
 * reads from `useMenuDesignerSave`'s simpler group/log state instead of
 * the DesignerSave event stream. Two groups: Menus, Personas.
 */
export default function MenuDesignerSaveModal({
    open, saveState, onClose,
}: {
    open: boolean;
    saveState: SaveState;
    onClose: () => void;
}) {
    const logEnd = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        logEnd.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }, [saveState.log.length]);

    const totalOps = saveState.groups.reduce((s, g) => s + g.total, 0);
    const doneOps = saveState.groups.reduce((s, g) => s + g.done, 0);
    const { phase } = saveState;

    return (
        <Dialog open={open} onClose={phase === 'running' ? undefined : onClose} maxWidth="md" fullWidth>
            <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                {phase === 'done' ? <T>Save Complete</T> : phase === 'aborted' ? <T>Save Aborted</T> : <T>Saving…</T>}
                {phase !== 'running' && (
                    <IconButton size="small" onClick={onClose}>
                        <CloseIcon />
                    </IconButton>
                )}
            </DialogTitle>

            <DialogContent dividers>
                {phase === 'done' && (
                    <Box sx={{ mb: 2 }}>
                        <Typography variant="body2" color="success.main">
                            <T>Everything saved successfully.</T>
                        </Typography>
                    </Box>
                )}

                <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(200px, 1fr) 2fr', gap: 2, minHeight: 280 }}>
                    {/* Left: per-group progress */}
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                        {saveState.groups.map((g) => (
                            <GroupRow key={g.name} group={g} />
                        ))}
                        {saveState.groups.length === 0 && (
                            <Typography variant="caption" color="text.secondary">
                                <T>Preparing…</T>
                            </Typography>
                        )}
                        {totalOps > 0 && (
                            <Box sx={{ mt: 1 }}>
                                <LinearProgress
                                    variant="determinate"
                                    value={Math.round((doneOps / totalOps) * 100)}
                                    color={phase === 'done' ? 'success' : 'primary'}
                                />
                                <Typography variant="caption" color="text.secondary">
                                    {doneOps} / {totalOps}
                                </Typography>
                            </Box>
                        )}
                    </Box>

                    {/* Right: log stream */}
                    <Box
                        sx={{
                            bgcolor: 'background.default',
                            border: 1,
                            borderColor: 'divider',
                            borderRadius: 1,
                            p: 1,
                            overflowY: 'auto',
                            maxHeight: 340,
                            fontFamily: 'monospace',
                            fontSize: 12,
                        }}
                    >
                        {saveState.log.map((entry) => (
                            <Box
                                key={entry.id}
                                sx={{
                                    color:
                                        entry.kind === 'error' ? 'error.main'
                                        : entry.kind === 'done' ? 'success.main'
                                        : 'text.primary',
                                    whiteSpace: 'pre-wrap',
                                }}
                            >
                                {entry.text}
                            </Box>
                        ))}
                        <div ref={logEnd} />
                    </Box>
                </Box>

                {phase === 'aborted' && saveState.errors.length > 0 && (
                    <Box
                        sx={{
                            mt: 2, p: 1.5,
                            border: 2, borderColor: 'error.main', borderRadius: 1,
                            bgcolor: 'error.light',
                            display: 'flex', alignItems: 'flex-start', gap: 2,
                        }}
                    >
                        <ErrorIcon color="error" />
                        <Box sx={{ flexGrow: 1 }}>
                            <Typography variant="body2" sx={{ fontWeight: 500 }}>
                                <T>Some changes could not be saved</T>
                            </Typography>
                            {saveState.errors.map((err, i) => (
                                <Typography key={i} variant="caption" sx={{ color: 'error.dark', display: 'block' }}>
                                    {err}
                                </Typography>
                            ))}
                        </Box>
                    </Box>
                )}
            </DialogContent>

            {phase === 'done' && (
                <DialogActions>
                    <Button onClick={onClose} variant="contained">
                        <T>Done</T>
                    </Button>
                </DialogActions>
            )}
            {phase === 'aborted' && (
                <DialogActions>
                    <Button onClick={onClose}><T>Close</T></Button>
                </DialogActions>
            )}
        </Dialog>
    );
}

function GroupRow({ group }: { group: SaveGroupState }) {
    const Icon = group.status === 'done' ? CheckCircleIcon
        : group.status === 'error' ? ErrorIcon
        : HourglassEmptyIcon;
    const color = group.status === 'done' ? 'success.main'
        : group.status === 'error' ? 'error.main'
        : group.status === 'in-progress' ? 'info.main'
        : 'text.disabled';
    return (
        <Box
            sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                px: 1, py: 0.5,
                borderRadius: 1,
                bgcolor: group.status === 'done' ? 'success.light' : 'transparent',
                border: 1,
                borderColor: group.status === 'error' ? 'error.main' : 'divider',
            }}
        >
            <Icon sx={{ fontSize: 18, color }} />
            <Typography variant="body2" sx={{ flexGrow: 1 }}>
                {group.label}
            </Typography>
            <Typography variant="caption" color="text.secondary">
                {group.done} / {group.total}
            </Typography>
        </Box>
    );
}
