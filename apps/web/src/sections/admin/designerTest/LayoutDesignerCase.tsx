import { useRef, useState } from 'react';
import { Box, Button, FormControl, InputLabel, MenuItem, Select, Typography } from '@mui/material';
import type { ILayout } from 'herp-types';
import useConfiguration from '../../../utils/useConfiguration';
import { DesignerSave, useChanges, useDesignerSave, type DesignerSaveRef } from '../designer/_shared/save/DesignerSave';
import { HistoryProvider } from '../designer/_shared/history/HistoryProvider';
import LayoutDesigner from '../designer/_shared/layout/LayoutDesigner';
import { unwrapList, type ListResponse } from './listResponse';

const NEW_OPTION = '__new';

/**
 * Phase-2 case: standalone LayoutDesigner driven by the new DesignerSave.
 * Pick a real layout from the backend or "+ new layout" to start blank.
 * Save logs the resulting create/update payload to console (dryRun).
 */
export default function LayoutDesignerCase() {
    const layoutsQuery = useConfiguration<ListResponse<ILayout>>('/layouts');
    const layouts = unwrapList(layoutsQuery.data);

    const [selected, setSelected] = useState<string>('');

    if (!selected) {
        return (
            <Box display="flex" flexDirection="column" gap={2} sx={{ mt: 2 }}>
                <FormControl size="small" sx={{ maxWidth: 480 }}>
                    <InputLabel>Layout</InputLabel>
                    <Select
                        label="Layout"
                        value={selected}
                        onChange={(e) => setSelected(String(e.target.value))}
                    >
                        <MenuItem value={NEW_OPTION}><em>+ new layout</em></MenuItem>
                        {layouts.map((l) => (
                            <MenuItem key={String(l._hid)} value={String(l._hid)}>
                                {l.label} — {String(l._hid)}
                            </MenuItem>
                        ))}
                    </Select>
                </FormControl>
                <Typography variant="caption" color="text.secondary">
                    Layouts loaded: {layouts.length}
                </Typography>
            </Box>
        );
    }

    return (
        <DesignerSave dryRun onChange={(c) => console.log('[LayoutDesigner] onChange', c)}>
            <HistoryProvider>
                <CaseInner selected={selected} onReset={() => setSelected('')} />
            </HistoryProvider>
        </DesignerSave>
    );
}

function CaseInner({ selected, onReset }: { selected: string; onReset: () => void }) {
    const api = useDesignerSave();
    const changes = useChanges();
    const saveRef = useRef<DesignerSaveRef | null>(null);
    saveRef.current = { save: api.save, getChanges: api.getChanges, getStoreState: api.getStoreState };

    const isNew = selected === NEW_OPTION;

    return (
        <Box display="flex" flexDirection="column" gap={2} sx={{ mt: 2 }}>
            <Box display="flex" gap={1} alignItems="center">
                <Button size="small" variant="outlined" onClick={onReset}>← change selection</Button>
                <Typography variant="body2" color="text.secondary">
                    {isNew ? 'New layout' : selected} · pending changes: {changes.length}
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
            <Box sx={{ height: 600, border: 1, borderColor: 'divider', borderRadius: 1, overflow: 'hidden' }}>
                {isNew
                    ? <LayoutDesigner createTemplate />
                    : <LayoutDesigner hid={selected} />}
            </Box>
        </Box>
    );
}
