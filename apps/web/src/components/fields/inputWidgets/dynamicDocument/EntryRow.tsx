import type { IEntryRow } from './entryModel';
import { Chip, IconButton, ListItemButton, ListItemText, Stack, Tooltip } from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import { useT } from '../../../translation/Translation';

interface Props {
    row: IEntryRow;
    selected: boolean;
    onSelect: (key: string) => void;
    /** Deletes an own entry — for a refined row that MEANS reset to inherited
     *  (the own entry under the shared key goes, the inherited one shows again). */
    onRemove: (key: string) => void;
}

/** One entry of the manager's list, with the delete affordance where deleting
 *  is meaningful: own rows and refined rows (an untouched inherited row has
 *  nothing of its own to delete). */
function EntryRow({ row, selected, onSelect, onRemove }: Props) {
    const t = useT();
    const removable = !row.inherited || row.refined;

    return (
        <ListItemButton selected={selected} onClick={() => onSelect(row.key)}>
            <ListItemText
                primary={String(row.entry.label || row.key)}
                secondary={
                    <Stack direction="row" spacing={0.5} component="span" sx={{ mt: 0.25 }}>
                        <Chip size="small" variant="outlined" label={String(row.entry.fieldType)} />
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
                        onClick={(event) => { event.stopPropagation(); onRemove(row.key); }}
                    >
                        <DeleteIcon fontSize="small" />
                    </IconButton>
                </Tooltip>
            )}
        </ListItemButton>
    );
}

export default EntryRow;
