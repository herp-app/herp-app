import type { IView } from 'herp-types';
import { MenuItem, Stack, TextField } from '@mui/material';
import { useMemo } from 'react';
import T from '../../../../../components/translation/Translation';

type SortDirection = 1 | -1;

/**
 * Picks the view's default sort — a single entity field + direction — and
 * emits it as a JSON-serialized IListSort (`{"<field>":-1}`) or '' for none.
 * Sort keys are field NAMES (they match the content paths the runtime query
 * sorts on), so the options come straight from the entity's field map.
 */
export function DefaultSortSetting({
    view, value, onChange,
}: {
    view: IView;
    /** Serialized IListSort or '' */
    value: string;
    onChange: (next: string) => void;
}) {
    const fields = useMemo(() => {
        const f = view.entity?.fields as Record<string, { name?: string; label?: string }> | undefined;
        if (!f) return [] as Array<{ name: string; label: string }>;
        return Object.entries(f).map(([key, fld]) => ({
            name: fld?.name ?? key,
            label: fld?.label ?? fld?.name ?? key,
        }));
    }, [view.entity]);

    const { field, direction } = useMemo<{ field: string; direction: SortDirection }>(() => {
        if (!value) return { field: '', direction: -1 };
        try {
            const parsed = JSON.parse(value) as Record<string, SortDirection>;
            const key = Object.keys(parsed)[0];
            return key ? { field: key, direction: parsed[key] === 1 ? 1 : -1 } : { field: '', direction: -1 };
        } catch {
            return { field: '', direction: -1 };
        }
    }, [value]);

    const emit = (nextField: string, nextDir: SortDirection) => {
        if (!nextField) { onChange(''); return; }
        onChange(JSON.stringify({ [nextField]: nextDir }));
    };

    return (
        <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
            <TextField
                select
                size="small"
                fullWidth
                label={<T>Sort field</T>}
                value={field}
                onChange={(e) => emit(e.target.value, direction)}
            >
                <MenuItem value=""><em><T>None</T></em></MenuItem>
                {fields.map((f) => (
                    <MenuItem key={f.name} value={f.name}><T>{f.label}</T></MenuItem>
                ))}
            </TextField>
            <TextField
                select
                size="small"
                sx={{ minWidth: 130 }}
                label={<T>Direction</T>}
                value={String(direction)}
                disabled={!field}
                onChange={(e) => emit(field, e.target.value === '1' ? 1 : -1)}
            >
                <MenuItem value="1"><T>Ascending</T></MenuItem>
                <MenuItem value="-1"><T>Descending</T></MenuItem>
            </TextField>
        </Stack>
    );
}
