import type { IEntryRow } from './entryModel';
import { IconButton } from "herp-ui";
import type { CSSProperties, HTMLAttributes } from 'react';
import { Box, Chip, ListItemButton, ListItemText, Stack, Tooltip } from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import { useT } from '../../../translation/Translation';

interface Props {
    row: IEntryRow;
    selected: boolean;
    onSelect: (key: string) => void;
    /** Deletes an own entry — for a refined row that MEANS reset to inherited
     *  (the own entry under the shared key goes, the inherited one shows again).
     *  Absent on a read-only manager. */
    onRemove?: (key: string) => void;
    /** Set for SORTABLE rows (own entries): spread onto the drag handle so
     *  the rest of the row stays freely clickable. */
    dragHandleProps?: HTMLAttributes<HTMLElement>;
    /** Row ref + transform style from the sortable wrapper. */
    rowRef?: (el: HTMLElement | null) => void;
    rowStyle?: CSSProperties;
}

/** One entry of the manager's list, with the delete affordance where deleting
 *  is meaningful: own rows and refined rows (an untouched inherited row has
 *  nothing of its own to delete). */
function EntryRow({ row, selected, onSelect, onRemove, dragHandleProps, rowRef, rowStyle }: Props) {
    const t = useT();
    const removable = !!onRemove && (!row.inherited || row.refined);

    return (
        <ListItemButton ref={rowRef} style={rowStyle} selected={selected} onClick={() => onSelect(row.key)}>
            {dragHandleProps && (
                <Box
                    component="span"
                    {...dragHandleProps}
                    sx={{ display: 'inline-flex', alignItems: 'center', mr: 0.5, color: 'action.disabled', cursor: 'grab', touchAction: 'none', outline: 'none' }}
                >
                    <DragIndicatorIcon fontSize="small" />
                </Box>
            )}
            <ListItemText
                primary={String(row.entry.label || row.key)}
                secondary={
                    <Stack direction="row" spacing={0.5} component="span" sx={{ mt: 0.25 }}>
                        <Chip size="small" variant="outlined" label={t(String(row.entry.fieldType))} />
                        {row.inherited && (
                            <Chip size="small" label={row.refined ? t('refined') : t('inherited')} />
                        )}
                    </Stack>
                }
                secondaryTypographyProps={{ component: 'span' }}
            />
            {removable && (
                <Tooltip title={row.inherited ? t('Reset to inherited') : t('Remove')}>
                    <IconButton
                        size="small"
                        onClick={(event) => { event.stopPropagation(); onRemove?.(row.key); }}
                    >
                        <DeleteIcon fontSize="small" />
                    </IconButton>
                </Tooltip>
            )}
        </ListItemButton>
    );
}

export default EntryRow;
