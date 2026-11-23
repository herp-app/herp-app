import { Stack, Tooltip } from '@mui/material';
import { Button, IconButton } from "herp-ui";
import UndoIcon from '@mui/icons-material/Undo';
import RedoIcon from '@mui/icons-material/Redo';
import { useHistory, useHistoryFlags } from './HistoryProvider';

/**
 * Unified history actions wired to the central `<HistoryProvider>`. Single
 * chronological undo/redo across LayoutDesigner, ElementPlacer, and any
 * future module that registers itself.
 */
export function useDesignerHistoryActions() {
    const history = useHistory();
    const flags = useHistoryFlags();
    return {
        undo: history.undo,
        redo: history.redo,
        canUndo: flags.canUndo,
        canRedo: flags.canRedo,
    };
}

interface DesignerHistoryButtonsProps {
    size?: 'small' | 'medium';
    /** 'icon' = compact IconButtons (default). 'text' = labeled Buttons. */
    variant?: 'icon' | 'text';
}

/**
 * Single Undo + Redo control covering all designer history. Mount once per
 * designer instance — typically in the designer's toolbar. Must be rendered
 * inside `<HistoryProvider>` (throws otherwise).
 */
export function DesignerHistoryButtons({ size = 'small', variant = 'icon' }: DesignerHistoryButtonsProps) {
    const { undo, redo, canUndo, canRedo } = useDesignerHistoryActions();

    if (variant === 'text') {
        return (
            <Stack direction="row" spacing={1}>
                <Button size={size} startIcon={<UndoIcon />} disabled={!canUndo} onClick={undo}>Undo</Button>
                <Button size={size} startIcon={<RedoIcon />} disabled={!canRedo} onClick={redo}>Redo</Button>
            </Stack>
        );
    }
    return (
        <Stack direction="row" spacing={0.5}>
            <Tooltip title="Undo (Ctrl+Z)">
                <span>
                    <IconButton size={size} disabled={!canUndo} onClick={undo}>
                        <UndoIcon fontSize="small" />
                    </IconButton>
                </span>
            </Tooltip>
            <Tooltip title="Redo (Ctrl+Shift+Z)">
                <span>
                    <IconButton size={size} disabled={!canRedo} onClick={redo}>
                        <RedoIcon fontSize="small" />
                    </IconButton>
                </span>
            </Tooltip>
        </Stack>
    );
}
