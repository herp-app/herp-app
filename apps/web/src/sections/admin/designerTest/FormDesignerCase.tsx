import { useState } from 'react';
import { Autocomplete, Box, Button, TextField, Typography } from '@mui/material';
import type { IForm } from 'herp-types';
import useConfiguration from '../../../utils/useConfiguration';
import FormDesigner from '../designer/forms/FormDesigner';
import type { SaveAction } from '../designer/_shared/save/DesignerSaveModal';
import { unwrapList, type ListResponse } from './listResponse';

const exampleSaveActions: SaveAction[] = [
    {
        id: 'alert-summary',
        label: 'Show alert with save summary',
        description: 'Pops a browser alert listing every saved resource.',
        isAvailable: (results) => results.length > 0,
        run: async (results) => {
            const lines = results.map((r) => `${r.type}: ${r.hid}${r.tempHid ? ` (was ${r.tempHid})` : ''}`);
            alert(`Saved ${results.length} item(s):\n\n${lines.join('\n')}`);
        },
    },
];

/**
 * Sandbox for the Phase-F1 `<FormDesigner>` skeleton. Pick a real form, mount
 * the designer in `dryRun` mode; every change-set update is logged to console.
 */
export default function FormDesignerCase() {
    const formsQuery = useConfiguration<ListResponse<IForm>>('/forms');
    const forms = unwrapList(formsQuery.data);
    const [selectedHid, setSelectedHid] = useState('');

    if (!selectedHid) {
        return (
            <Box display="flex" flexDirection="column" gap={2} sx={{ mt: 2 }}>
                <Autocomplete<IForm>
                    size="small"
                    sx={{ maxWidth: 560 }}
                    options={forms}
                    autoHighlight
                    openOnFocus
                    getOptionLabel={(f) => `${f.label} · ${String(f._hid)}`}
                    isOptionEqualToValue={(a, b) => String(a._hid) === String(b._hid)}
                    filterOptions={(options, state) => {
                        const q = state.inputValue.trim().toLowerCase();
                        if (!q) return options;
                        return options.filter((f) => {
                            const label = (f.label ?? '').toLowerCase();
                            const hid = String(f._hid).toLowerCase();
                            const name = (f.name ?? '').toLowerCase();
                            return label.includes(q) || hid.includes(q) || name.includes(q);
                        });
                    }}
                    renderOption={(props, f) => (
                        <li {...props} key={String(f._hid)}>
                            <Box display="flex" flexDirection="column" sx={{ width: '100%' }}>
                                <Typography variant="body2">{f.label}</Typography>
                                <Typography variant="caption" color="text.secondary">
                                    {f.name} · {String(f._hid)}
                                </Typography>
                            </Box>
                        </li>
                    )}
                    onChange={(_, value) => {
                        if (value) setSelectedHid(String(value._hid));
                    }}
                    renderInput={(params) => (
                        <TextField {...params} label="Form" placeholder="Search by label, hid or name…" />
                    )}
                />
                <Typography variant="caption" color="text.secondary">
                    Forms loaded: {forms.length}
                </Typography>
            </Box>
        );
    }

    return (
        <Box display="flex" flexDirection="column" gap={1} sx={{ mt: 2 }}>
            <Box display="flex" gap={1} alignItems="center">
                <Button size="small" variant="outlined" onClick={() => setSelectedHid('')}>
                    ← change selection
                </Button>
                <Typography variant="body2" color="text.secondary">{selectedHid}</Typography>
            </Box>
            <Box sx={{ height: 700, border: 1, borderColor: 'divider', borderRadius: 1, overflow: 'hidden' }}>
                <FormDesigner
                    hid={selectedHid}
                    dryRun
                    onChange={(c) => console.log('[FormDesigner] onChange', c)}
                    saveActions={exampleSaveActions}
                />
            </Box>
        </Box>
    );
}
