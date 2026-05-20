import type { IDisplay, IElementDisplayVariant, IListResponse } from 'herp-types';
import { Autocomplete, Box, FormControl, InputLabel, MenuItem, Select, TextField, Typography } from '@mui/material';
import { useMemo } from 'react';
import useConfiguration from '../../../../../utils/useConfiguration';
import { getHid } from '../../../../../utils/helper';

/**
 * Settings panel for the `display` slot-element variant. Three controls:
 *   - displayReference: which Display configuration to use.
 *   - contentId: which content record to render against the chosen Display.
 *     Phase 1 treats this as a literal hid string; a future iteration will
 *     accept herp-expressions resolved against the surrounding form context.
 *   - wrapper: card / plain / none — same enum as `text`.
 */
export function DisplayElementSettings({
    value, onChange,
}: {
    value: IElementDisplayVariant;
    onChange: (next: IElementDisplayVariant) => void;
}) {
    const { data } = useConfiguration<IListResponse<IDisplay>>('/displays');
    const options = useMemo<IDisplay[]>(() => data?.data ?? [], [data]);

    const currentHid = typeof value.displayReference === 'string'
        ? value.displayReference
        : value.displayReference ? getHid(value.displayReference) : '';
    const selected = useMemo(
        () => options.find((d) => getHid(d._hid) === currentHid) ?? null,
        [options, currentHid],
    );

    const wrapper = value.wrapper ?? 'plain';

    return (
        <Box sx={{ p: 2, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Typography variant="subtitle2">Display Element</Typography>
            <Autocomplete<IDisplay>
                options={options}
                value={selected}
                onChange={(_, next) => {
                    if (!next) return;
                    onChange({ ...value, displayReference: String(next._hid) });
                }}
                getOptionLabel={(o) => o?.label ?? String(o?._hid ?? '')}
                isOptionEqualToValue={(o, v) => String(o._hid) === String(v._hid)}
                renderInput={(params) => (
                    <TextField {...params} label="Display" size="small" />
                )}
                size="small"
            />
            <TextField
                label="Content ID"
                value={value.contentId ?? ''}
                onChange={(e) => onChange({ ...value, contentId: e.target.value })}
                fullWidth
                size="small"
                placeholder="Hid of the content record to render"
                helperText="Phase 1 — literal hid. Expression resolution lands later."
            />
            <FormControl size="small" fullWidth>
                <InputLabel id="display-wrapper-label">Wrapper</InputLabel>
                <Select
                    labelId="display-wrapper-label"
                    label="Wrapper"
                    value={wrapper}
                    onChange={(e) => onChange({ ...value, wrapper: e.target.value as IElementDisplayVariant['wrapper'] })}
                >
                    <MenuItem value="card">Card</MenuItem>
                    <MenuItem value="plain">Plain</MenuItem>
                    <MenuItem value="none">None</MenuItem>
                </Select>
            </FormControl>
        </Box>
    );
}
