import { useRef, useState } from 'react';
import { Box, Button, FormControl, InputLabel, MenuItem, Select, Stack, Typography } from '@mui/material';
import { useDraggable } from '@dnd-kit/core';
import type { ILayout } from 'herp-types';
import useConfiguration from '../../../utils/useConfiguration';
import { DesignerSave, useChanges, useDesignerSave, type DesignerSaveRef } from '../designer/_shared/DesignerSave';
import LayoutDesigner, { LayoutDesignerEditor } from '../designer/_shared/LayoutDesigner';
import ElementPlacer, { useElementPlacer, type IPlacedElement } from '../designer/_shared/ElementPlacer';
import { unwrapList, type ListResponse } from './listResponse';

const NEW_OPTION = '__new';

interface DemoElement extends IPlacedElement {
    color: string;
}

const COLORS = ['#1976d2', '#9c27b0', '#2e7d32', '#ed6c02', '#d32f2f'];
let elementCounter = 0;

/**
 * Phase-3 case: ElementPlacer mounted as a CHILD of LayoutDesigner.
 *
 * - LayoutDesigner owns layout state + the DndContext (via DesignerDndShell).
 * - ElementPlacer maintains placer state, exposes a DnD extension via context,
 *   and provides the slot renderer.
 * - The PlacerPalette's items use `useDraggable` (`type: 'element'`) and live
 *   inside the same DndContext as the canvas — drop them onto slots to place.
 * - Placed elements are draggable too: drag to another slot to move.
 */
export default function ElementPlacerCase() {
    const layoutsQuery = useConfiguration<ListResponse<ILayout>>('/layouts');
    const layouts = unwrapList(layoutsQuery.data);
    const [selected, setSelected] = useState('');

    if (!selected) {
        return (
            <Box display="flex" flexDirection="column" gap={2} sx={{ mt: 2 }}>
                <FormControl size="small" sx={{ maxWidth: 480 }}>
                    <InputLabel>Layout</InputLabel>
                    <Select label="Layout" value={selected} onChange={(e) => setSelected(String(e.target.value))}>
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
        <DesignerSave dryRun onChange={(c) => console.log('[ElementPlacer] onChange', c)}>
            <CaseInner selected={selected} onReset={() => setSelected('')} />
        </DesignerSave>
    );
}

function CaseInner({ selected, onReset }: { selected: string; onReset: () => void }) {
    const api = useDesignerSave();
    const changes = useChanges();
    const saveRef = useRef<DesignerSaveRef | null>(null);
    saveRef.current = { save: api.save, getChanges: api.getChanges };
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
                <LayoutDesigner {...(isNew ? { createTemplate: true } : { hid: selected })}>
                    <PlacerComposition />
                </LayoutDesigner>
            </Box>
        </Box>
    );
}

function PlacerComposition() {
    return (
        <ElementPlacer<DemoElement>
            renderElement={(el) => (
                <Box
                    sx={{
                        px: 1,
                        py: 0.5,
                        bgcolor: el.color,
                        color: 'white',
                        borderRadius: 1,
                        fontSize: 12,
                        display: 'inline-block',
                    }}
                >
                    {el.label}
                </Box>
            )}
        >
            <Box sx={{ display: 'flex', height: '100%' }}>
                <Box sx={{ width: 220, minWidth: 220, borderRight: 1, borderColor: 'divider', p: 1, overflow: 'auto' }}>
                    <PlacerPalette />
                </Box>
                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                    <LayoutDesignerEditor />
                </Box>
            </Box>
        </ElementPlacer>
    );
}

interface PaletteItem {
    label: string;
    color: string;
    /** When true, the item can only be placed once and is hidden/disabled afterwards. */
    singleUse?: boolean;
}

const PALETTE_ITEMS: PaletteItem[] = [
    { label: 'Card', color: COLORS[0], singleUse: true }, // demo: only one Card allowed
    { label: 'Chart', color: COLORS[1] },
    { label: 'Table', color: COLORS[2] },
    { label: 'Note', color: COLORS[3] },
];

function PlacerPalette() {
    const { state, dispatch, slotIds } = useElementPlacer<DemoElement>();

    // Lookup: which palette labels are already placed?
    const placedLabels = new Set(state.elements.map((e) => (e as DemoElement & { paletteLabel?: string }).paletteLabel));

    return (
        <Stack spacing={1}>
            <Typography variant="subtitle2">Placer palette</Typography>
            <Typography variant="caption" color="text.secondary">
                {slotIds.length === 0
                    ? 'Add a slot to the layout to enable placement.'
                    : `Drag onto a slot (${slotIds.length} available).`}
            </Typography>

            <Stack spacing={0.5}>
                {PALETTE_ITEMS.map((item) => {
                    const used = item.singleUse === true && placedLabels.has(item.label);
                    return <PaletteDraggable key={item.label} item={item} disabled={used} />;
                })}
            </Stack>

            <Typography variant="caption" color="text.secondary" sx={{ mt: 1 }}>
                Placed: {state.elements.length}
            </Typography>
            <Stack spacing={0.5}>
                {state.elements.map((el) => (
                    <Box key={el.id} display="flex" alignItems="center" gap={1}>
                        <Box sx={{ width: 12, height: 12, bgcolor: el.color, borderRadius: '50%' }} />
                        <Typography variant="caption" sx={{ flexGrow: 1 }}>{el.label}</Typography>
                        <Button size="small" onClick={() => dispatch({ type: 'PLACED_DELETE', id: el.id })}>×</Button>
                    </Box>
                ))}
            </Stack>
        </Stack>
    );
}

function PaletteDraggable({ item, disabled }: { item: PaletteItem; disabled?: boolean }) {
    const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
        id: `palette-element:${item.label}`,
        data: { type: 'element', paletteLabel: item.label, color: item.color, label: item.label },
        disabled,
    });
    return (
        <Box
            ref={setNodeRef}
            {...(disabled ? {} : attributes)}
            {...(disabled ? {} : listeners)}
            sx={{
                px: 1,
                py: 0.75,
                bgcolor: item.color,
                color: 'white',
                borderRadius: 1,
                cursor: disabled ? 'not-allowed' : 'grab',
                fontSize: 13,
                opacity: disabled ? 0.35 : (isDragging ? 0.4 : 1),
                userSelect: 'none',
                position: 'relative',
            }}
        >
            {item.label}
            {disabled && (
                <Box component="span" sx={{ ml: 1, fontSize: 11, opacity: 0.85 }}>
                    · placed
                </Box>
            )}
        </Box>
    );
}
