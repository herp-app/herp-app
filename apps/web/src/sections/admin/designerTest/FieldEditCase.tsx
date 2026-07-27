import { useRef, useState } from 'react';
import { Autocomplete, Box, Button, TextField, Typography } from '@mui/material';
import type { IField } from 'herp-types';
import useConfiguration from '../../../utils/useConfiguration';
import { DesignerSave, useChanges, useDesignerSave, type DesignerSaveRef } from '../designer/_shared/save/DesignerSave';
import FieldEdit from '../designer/_shared/field/FieldEdit';
import { unwrapList, type ListResponse } from './listResponse';

/**
 * Sandbox for `<FieldEdit>`. Pick a real field, mount the editor inside a
 * `<DesignerSave dryRun>`, and watch the change set: every form edit pushes a
 * full `field:update` snapshot; widget selection inside the chooser dialogs
 * additionally pushes `inputWidget` / `displayWidget` ops. Save logs the
 * resulting payload to console (no real backend write).
 */
export default function FieldEditCase() {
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
        <DesignerSave dryRun onChange={(c) => console.log('[FieldEdit] onChange', c)}>
            <Inner selectedHid={selectedHid} onReset={() => setSelectedHid('')} />
        </DesignerSave>
    );
}

function Inner({ selectedHid, onReset }: { selectedHid: string; onReset: () => void }) {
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
                <FieldEdit hid={selectedHid} />
            </Box>
        </Box>
    );
}
