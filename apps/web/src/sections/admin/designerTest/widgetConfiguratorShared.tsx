import { useRef, useState } from 'react';
import { Autocomplete, Box, Button, TextField, Typography } from '@mui/material';
import type { IField } from 'herp-types';
import useConfiguration from '../../../utils/useConfiguration';
import { DesignerSave, useChanges, useDesignerSave, type DesignerSaveRef } from '../designer/_shared/save/DesignerSave';
import { WidgetConfigurator, type WidgetMode } from '../designer/_shared/widget/WidgetConfigurator';
import { unwrapList, type ListResponse } from './listResponse';

/**
 * Shared shell for Phase-4 cases. Picks a real field, then mounts the
 * `<WidgetConfigurator>` for the chosen mode inside a `<DesignerSave dryRun>`.
 * Save logs the resulting `inputWidget`/`displayWidget` create + `field`
 * update payload to console.
 */
export function WidgetConfiguratorCaseShell({ mode }: { mode: WidgetMode }) {
    const fieldsQuery = useConfiguration<ListResponse<IField>>('/fields');
    const fields = unwrapList(fieldsQuery.data);
    const [selectedHid, setSelectedHid] = useState('');

    if (!selectedHid) {
        return (
            <Box display="flex" flexDirection="column" gap={2} sx={{ mt: 2 }}>
                <Autocomplete<IField>
                    size="small"
                    sx={{ maxWidth: 560 }}
                    options={fields}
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
                            const fieldType = (f.fieldType ?? '').toLowerCase();
                            return label.includes(q) || hid.includes(q) || name.includes(q) || fieldType.includes(q);
                        });
                    }}
                    renderOption={(props, f) => (
                        <li {...props} key={String(f._hid)}>
                            <Box display="flex" flexDirection="column" sx={{ width: '100%' }}>
                                <Typography variant="body2">{f.label}</Typography>
                                <Typography variant="caption" color="text.secondary">
                                    {f.fieldType} · {String(f._hid)}
                                </Typography>
                            </Box>
                        </li>
                    )}
                    onChange={(_, value) => {
                        if (value) setSelectedHid(String(value._hid));
                    }}
                    renderInput={(params) => (
                        <TextField {...params} label="Field" placeholder="Search by label, hid, name or type…" />
                    )}
                />
                <Typography variant="caption" color="text.secondary">
                    Fields loaded: {fields.length}
                </Typography>
            </Box>
        );
    }

    return (
        <DesignerSave dryRun onChange={(c) => console.log(`[${mode}WidgetConfigurator] onChange`, c)}>
            <Inner mode={mode} selectedHid={selectedHid} onReset={() => setSelectedHid('')} />
        </DesignerSave>
    );
}

function Inner({ mode, selectedHid, onReset }: { mode: WidgetMode; selectedHid: string; onReset: () => void }) {
    const api = useDesignerSave();
    const changes = useChanges();
    const saveRef = useRef<DesignerSaveRef | null>(null);
    saveRef.current = { save: api.save, getChanges: api.getChanges, getStoreState: api.getStoreState };

    return (
        <Box display="flex" flexDirection="column" gap={2} sx={{ mt: 2 }}>
            <Box display="flex" gap={1} alignItems="center">
                <Button size="small" variant="outlined" onClick={onReset}>← change selection</Button>
                <Typography variant="body2" color="text.secondary">
                    {selectedHid} · pending: {changes.length}
                </Typography>
                <Button
                    size="small"
                    variant="contained"
                    disabled={changes.length === 0}
                    onClick={() => saveRef.current?.save()}
                >
                    Save (dryRun → console)
                </Button>
            </Box>
            <Box sx={{ p: 2, border: 1, borderColor: 'divider', borderRadius: 1 }}>
                <WidgetConfigurator hid={selectedHid} mode={mode} />
            </Box>
        </Box>
    );
}
