import { useRef, useState } from 'react';
import {
    Box, Button, FormControl, InputLabel, MenuItem, Select, Stack, Tab, Tabs, Typography,
} from '@mui/material';
import { useDraggable } from '@dnd-kit/core';
import type { ILayout } from 'herp-types';
import useConfiguration from '../../../utils/useConfiguration';
import { DesignerSave, useChanges, useDesignerSave, type DesignerSaveRef } from '../designer/_shared/save/DesignerSave';
import { HistoryProvider } from '../designer/_shared/history/HistoryProvider';
import LayoutDesigner, {
    LayoutDesignerCanvas,
    LayoutDesignerBottomBar,
    LayoutDesignerSettings,
} from '../designer/_shared/layout/LayoutDesigner';
import { LayoutPaletteItems } from '../designer/_shared/layout/LayoutPaletteItems';
import { DesignerHistoryButtons } from '../designer/_shared/history/DesignerHistoryButtons';
import ElementPlacer, { useElementPlacer, type IPlacedElement } from '../designer/_shared/layout/ElementPlacer';
import SidebarRight from '../../../ui/SidebarRight';
import { unwrapList, type ListResponse } from './listResponse';

const NEW_OPTION = '__new';

interface DemoElement extends IPlacedElement {
    color: string;
    paletteLabel?: string;
}

const COLORS = ['#1976d2', '#9c27b0', '#2e7d32', '#ed6c02', '#d32f2f'];

/**
 * Phase-3 case: ElementPlacer mounted as a CHILD of LayoutDesigner.
 *
 * - LayoutDesigner owns layout state + the DndContext (via DesignerDndShell)
 *   and Cmd+Z routing (placer-first via `useDesignerHistoryShortcuts`).
 * - ElementPlacer maintains placer state, registers its DnD extension into
 *   the shared registry ref, and provides the slot renderer.
 * - This case mounts the layout palette and placer palette in **tabs** and
 *   composes the canvas + right settings sidebar directly — demonstrating
 *   that the editor is a free-form arrangement of small primitives, not a
 *   monolith.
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
            <Box sx={{ height: 600, border: 1, borderColor: 'divider', borderRadius: 1, overflow: 'hidden' }}>
                <LayoutDesigner {...(isNew ? { createTemplate: true } : { hid: selected })}>
                    <PlacerComposition
                        toolbarLeft={
                            <>
                                <Button size="small" variant="outlined" onClick={onReset}>← change selection</Button>
                                <Typography variant="body2" color="text.secondary">
                                    {isNew ? 'New layout' : selected} · pending: {changes.length}
                                </Typography>
                            </>
                        }
                        toolbarRight={
                            <Button
                                size="small"
                                variant="contained"
                                disabled={changes.length === 0}
                                onClick={() => saveRef.current?.save()}
                            >
                                Save (dryRun → console)
                            </Button>
                        }
                    />
                </LayoutDesigner>
            </Box>
        </Box>
    );
}

interface PlacerCompositionProps {
    toolbarLeft?: React.ReactNode;
    toolbarRight?: React.ReactNode;
}

function PlacerComposition({ toolbarLeft, toolbarRight }: PlacerCompositionProps) {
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
            <ComposedEditor toolbarLeft={toolbarLeft} toolbarRight={toolbarRight} />
        </ElementPlacer>
    );
}

/**
 * Manual composition of the editor — instead of `<LayoutDesignerEditor />` we
 * spell out the parts so the layout palette and placer palette share a Tabs
 * container, and one unified `<DesignerHistoryButtons>` covers both stores.
 *
 * Mounted INSIDE `<ElementPlacer>` so the unified history button can read the
 * placer's reactive canUndo/canRedo via context.
 */
function ComposedEditor({ toolbarLeft, toolbarRight }: PlacerCompositionProps) {
    const [tab, setTab] = useState<'layout' | 'placer'>('layout');

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', m: -2 }}>
            <Box
                sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1,
                    px: 2,
                    py: 1,
                    borderBottom: 1,
                    borderColor: 'divider',
                    bgcolor: 'background.paper',
                }}
                onMouseDown={(e) => e.stopPropagation()}
            >
                {toolbarLeft}
                <Box sx={{ flexGrow: 1 }} />
                <DesignerHistoryButtons />
                {toolbarRight}
            </Box>
            <Box sx={{ display: 'flex', flexGrow: 1, minHeight: 0 }}>
                <Box
                    sx={{
                        width: 280,
                        minWidth: 280,
                        borderRight: 1,
                        borderColor: 'divider',
                        bgcolor: 'background.paper',
                        display: 'flex',
                        flexDirection: 'column',
                    }}
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="fullWidth">
                        <Tab value="layout" label="Layout" />
                        <Tab value="placer" label="Placer" />
                    </Tabs>
                    <Box sx={{ flexGrow: 1, overflow: 'auto' }}>
                        {tab === 'layout' ? <LayoutPaletteItems /> : <PlacerPalette />}
                    </Box>
                </Box>
                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                    <SidebarRight
                        id="elementPlacerCaseSettings"
                        open={true}
                        sidebar={
                            <Box onMouseDown={(e) => e.stopPropagation()}>
                                <LayoutDesignerSettings />
                            </Box>
                        }
                    >
                        <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
                            <Box sx={{ flexGrow: 1, overflow: 'auto' }}>
                                <LayoutDesignerCanvas />
                            </Box>
                            <LayoutDesignerBottomBar />
                        </Box>
                    </SidebarRight>
                </Box>
            </Box>
        </Box>
    );
}

interface PaletteItem {
    label: string;
    color: string;
    singleUse?: boolean;
}

const PALETTE_ITEMS: PaletteItem[] = [
    { label: 'Card', color: COLORS[0], singleUse: true },
    { label: 'Chart', color: COLORS[1] },
    { label: 'Table', color: COLORS[2] },
    { label: 'Note', color: COLORS[3] },
];

function PlacerPalette() {
    const { state, dispatch, slotIds } = useElementPlacer<DemoElement>();
    const placedLabels = new Set(state.elements.map((e) => e.paletteLabel));

    return (
        <Stack spacing={1} sx={{ p: 1 }}>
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
