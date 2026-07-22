import React, { useRef, useState } from 'react';
import { Box, Button, FormControl, InputLabel, MenuItem, Select, Typography } from '@mui/material';
import type { IForm, ILayout } from 'herp-types';
import useConfiguration from '../../../utils/useConfiguration';
import {
    DesignerSave,
    useChanges,
    useDesignerSave,
    type DesignerSaveRef,
} from '../designer/_shared/save/DesignerSave';
import { newTempHid } from '../designer/_shared/save/references';
import { unwrapList, type ListResponse } from './listResponse';

/**
 * Phase-1 smoke test: exercises DesignerSave's change tracking, dependency
 * ordering and temp-hid rewriting against real backend list data.
 *
 * - "Push update on selected form" pushes one update op against a real form hid.
 * - "Push create chain" pushes a `create` layout + `create` form that references
 *   it via `layoutHid` — Save logs both in SAVE_ORDER with the layout's tempHid
 *   rewritten to its simulated real hid in the form payload.
 */
export default function DesignerSaveSmoke() {
    return (
        <DesignerSave dryRun onChange={(c) => console.log('[DesignerSave] onChange', c)}>
            <SmokeInner />
        </DesignerSave>
    );
}

function SmokeInner() {
    const formsQuery = useConfiguration<ListResponse<IForm>>('/forms');
    const layoutsQuery = useConfiguration<ListResponse<ILayout>>('/layouts');
    const forms: IForm[] = unwrapList(formsQuery.data);
    const layouts: ILayout[] = unwrapList(layoutsQuery.data);

    const [selectedFormHid, setSelectedFormHid] = useState<string>('');
    const { pushChange } = useDesignerSave();
    const changes = useChanges();
    const saveRef = useRef<DesignerSaveRef | null>(null);

    return (
        <Box display="flex" flexDirection="column" gap={2} sx={{ mt: 2 }}>
            <FormControl size="small" sx={{ maxWidth: 480 }}>
                <InputLabel>Form (real)</InputLabel>
                <Select
                    label="Form (real)"
                    value={selectedFormHid}
                    onChange={(e) => setSelectedFormHid(String(e.target.value))}
                >
                    {forms.map((f) => (
                        <MenuItem key={String(f._hid)} value={String(f._hid)}>
                            {f.label} — {String(f._hid)}
                        </MenuItem>
                    ))}
                </Select>
            </FormControl>

            <Box display="flex" gap={1} flexWrap="wrap">
                <Button
                    variant="outlined"
                    disabled={!selectedFormHid}
                    onClick={() =>
                        pushChange({
                            type: 'form',
                            op: {
                                kind: 'update',
                                hid: selectedFormHid,
                                data: { label: `Edited at ${new Date().toLocaleTimeString()}` },
                            },
                        })
                    }
                >
                    Push update on selected form
                </Button>

                <Button
                    variant="outlined"
                    onClick={() => {
                        const layoutTemp = newTempHid('layout');
                        const formTemp = newTempHid('form');
                        pushChange({
                            type: 'layout',
                            op: {
                                kind: 'create',
                                tempHid: layoutTemp,
                                data: { name: 'smoke_layout', label: 'Smoke Layout', bundle: 'Bundle.test' },
                            },
                        });
                        pushChange({
                            type: 'form',
                            op: {
                                kind: 'create',
                                tempHid: formTemp,
                                data: { name: 'smoke_form', label: 'Smoke Form', layoutHid: layoutTemp },
                            },
                        });
                    }}
                >
                    Push create-chain (layout + form referencing it)
                </Button>

                <Button
                    variant="contained"
                    color="primary"
                    disabled={changes.length === 0}
                    onClick={() => saveRef.current?.save()}
                >
                    Save (dryRun → console)
                </Button>
            </Box>

            <Box>
                <Typography variant="body2" color="text.secondary">
                    Pending changes: {changes.length}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                    Layouts loaded: {layouts.length} · Forms loaded: {forms.length}
                </Typography>
            </Box>

            <SaveRefBridge saveRefOut={saveRef} />
        </Box>
    );
}

/**
 * Bridges the imperative saveRef out so the Save button (which lives at the
 * same level as DesignerSave's children) can call save() without re-rendering
 * on every change.
 */
function SaveRefBridge({ saveRefOut }: { saveRefOut: React.MutableRefObject<DesignerSaveRef | null> }) {
    const api = useDesignerSave();
    saveRefOut.current = { save: api.save, getChanges: api.getChanges, getStoreState: api.getStoreState };
    return null;
}
