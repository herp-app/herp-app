import type { IElementTextVariant } from 'herp-types';
import { Box, FormControl, InputLabel, MenuItem, Select, TextField, Typography } from '@mui/material';

/**
 * Settings panel for the `text` slot-element variant. Two controls today:
 *   - body: multi-line markdown source
 *   - wrapper: `card` / `plain` / `none` (defaults to `plain` at render time)
 *
 * `onChange` receives the full updated variant payload — the parent
 * (`PlacementSettings`) wraps it back into `{ text: … }` and dispatches a
 * `PLACED_UPDATE` so FormSync / DisplaySync pick the new shape up on the
 * next render.
 */
export function TextElementSettings({
    value, onChange,
}: {
    value: IElementTextVariant;
    onChange: (next: IElementTextVariant) => void;
}) {
    const wrapper = value.wrapper ?? 'plain';
    return (
        <Box sx={{ p: 2, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Typography variant="subtitle2">Text Element</Typography>
            <TextField
                label="Body (markdown)"
                value={value.body ?? ''}
                onChange={(e) => onChange({ ...value, body: e.target.value })}
                multiline
                minRows={6}
                fullWidth
                size="small"
                placeholder="**Heading**&#10;Inline text body — supports markdown headings, paragraphs, links, lists."
            />
            <FormControl size="small" fullWidth>
                <InputLabel id="text-wrapper-label">Wrapper</InputLabel>
                <Select
                    labelId="text-wrapper-label"
                    label="Wrapper"
                    value={wrapper}
                    onChange={(e) => onChange({ ...value, wrapper: e.target.value as IElementTextVariant['wrapper'] })}
                >
                    <MenuItem value="card">Card</MenuItem>
                    <MenuItem value="plain">Plain</MenuItem>
                    <MenuItem value="none">None</MenuItem>
                </Select>
            </FormControl>
        </Box>
    );
}
