import type { IValues, IView } from 'herp-types';
import { MenuItem, Stack, TextField } from '@mui/material';
import T from '../../../../../components/translation/Translation';
import useConfiguration from '../../../../../utils/useConfiguration';
import { getHid } from '../../../../../utils/helper';

interface PickableResource { _hid: IValues['_hid']; label?: string; name?: string; bundle?: unknown; entity?: unknown }

/**
 * Card display + sidebar-edit-form pickers for the kanban view. Lives
 * in its own fieldset next to "Columns" — both bindings shape how a
 * card is rendered and edited, separate concern from the column list.
 */
export function KanbanBindingsEditor({
    view, onViewTypeChange,
}: {
    view: IView;
    onViewTypeChange: (next: IView['viewType']) => void;
}) {
    const kanban = view.viewType?.kanban;
    const entityHid = getHid(view.entity?._hid);
    const formsEndpoint = entityHid
        ? `/forms?filter={"_hid": "", "fields": {"entity": {"$eq": "${entityHid}"}}}`
        : undefined;
    const displaysEndpoint = entityHid
        ? `/displays?filter={"_hid": "", "fields": {"entity": {"$eq": "${entityHid}"}}}`
        : undefined;
    const { data: formsResp } = useConfiguration<{ data: PickableResource[] }>(formsEndpoint);
    const { data: displaysResp } = useConfiguration<{ data: PickableResource[] }>(displaysEndpoint);

    if (!kanban) return null;

    const cardDisplayHid = getHid(kanban.cardDisplay) || undefined;
    const editFormHid = getHid(kanban.editForm) || undefined;

    const setBinding = <K extends 'cardDisplay' | 'editForm'>(key: K, hid: string) => {
        onViewTypeChange({
            ...view.viewType,
            kanban: {
                ...kanban,
                [key]: hid as unknown as typeof kanban[K],
            },
        });
    };

    return (
        <Stack spacing={2}>
            <TextField
                select
                size="small"
                fullWidth
                label={<T>Card display</T> as unknown as string}
                value={cardDisplayHid ?? ''}
                onChange={(e) => setBinding('cardDisplay', e.target.value)}
                SelectProps={{ displayEmpty: true }}
                helperText={<T>The display rendered on each card in the board.</T>}
            >
                <MenuItem value=""><em><T>Pick a display…</T></em></MenuItem>
                {(displaysResp?.data ?? []).map((d) => (
                    <MenuItem key={String(d._hid)} value={String(d._hid)}>
                        {d.label || d.name || String(d._hid)}
                    </MenuItem>
                ))}
            </TextField>
            <TextField
                select
                size="small"
                fullWidth
                label={<T>Sidebar edit form</T> as unknown as string}
                value={editFormHid ?? ''}
                onChange={(e) => setBinding('editForm', e.target.value)}
                SelectProps={{ displayEmpty: true }}
                helperText={<T>The form that opens in the right sidebar when a card is clicked.</T>}
            >
                <MenuItem value=""><em><T>Pick a form…</T></em></MenuItem>
                {(formsResp?.data ?? []).map((f) => (
                    <MenuItem key={String(f._hid)} value={String(f._hid)}>
                        {f.label || f.name || String(f._hid)}
                    </MenuItem>
                ))}
            </TextField>
        </Stack>
    );
}
