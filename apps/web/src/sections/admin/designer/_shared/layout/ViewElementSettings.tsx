import type { IElementViewVariant, IListResponse, IView } from 'herp-types';
import { Autocomplete, Box, TextField, Typography } from '@mui/material';
import { useMemo } from 'react';
import useConfiguration from '../../../../../utils/useConfiguration';
import { getHid } from '../../../../../utils/helper';

/**
 * Settings panel for the `view` slot-element variant. One control today —
 * the View reference picker. `filterOverride` is intentionally left out of
 * the UI for now; once we land a real filter-builder it slots in below the
 * picker without changing the variant payload shape.
 *
 * The picker pulls `/views` and feeds the resulting list into an
 * `Autocomplete`. Backend list endpoints return `{ data, length }`, so we
 * use the standard `IListResponse<IView>` shape.
 */
export function ViewElementSettings({
    value, onChange,
}: {
    value: IElementViewVariant;
    onChange: (next: IElementViewVariant) => void;
}) {
    const { data } = useConfiguration<IListResponse<IView>>('/views');
    const options = useMemo<IView[]>(() => data?.data ?? [], [data]);

    const currentHid = typeof value.viewReference === 'string'
        ? value.viewReference
        : value.viewReference ? getHid(value.viewReference) : '';
    const selected = useMemo(
        () => options.find((v) => getHid(v._hid) === currentHid) ?? null,
        [options, currentHid],
    );

    return (
        <Box sx={{ p: 2, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Typography variant="subtitle2">View Element</Typography>
            <Autocomplete<IView>
                options={options}
                value={selected}
                onChange={(_, next) => {
                    if (!next) return;
                    onChange({ ...value, viewReference: String(next._hid) });
                }}
                getOptionLabel={(o) => o?.label ?? String(o?._hid ?? '')}
                isOptionEqualToValue={(o, v) => String(o._hid) === String(v._hid)}
                renderInput={(params) => (
                    <TextField {...params} label="View" size="small" />
                )}
                size="small"
            />
        </Box>
    );
}
