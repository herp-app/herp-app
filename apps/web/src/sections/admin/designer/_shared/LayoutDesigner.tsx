import type { ILayout, ILayoutRegion, ISchema } from 'herp-types';
import React, { useEffect, useRef } from 'react';
import { DndContext, DragOverlay } from '@dnd-kit/core';
import { Box, Chip, styled } from '@mui/material';
import LoadingConfiguration from '../../../../ui/loadingIndicators/LoadingConfiguration';
import useConfiguration from '../../../../utils/useConfiguration';
import SidebarRight from '../../../../ui/SidebarRight';
import {
    LayoutDesignerProvider,
    useLayoutDesignerState,
    ELEMENT_TYPE_LABELS,
    type LayoutElementType,
} from '../layouts/LayoutDesignerContext';
import LayoutDesignerCanvas from '../layouts/LayoutDesignerCanvas';
import LayoutDesignerSidebar, { LayoutDesignerPaletteSidebar } from '../layouts/LayoutDesignerSidebar';
import LayoutDesignerBottomBar from '../layouts/LayoutDesignerBottomBar';
import { useDesignerSave } from './DesignerSave';
import { unfreezeForDesigner } from './unfreezeForDesigner';
import { useDesignerDnd, useDesignerHistoryShortcuts, PlacerRegistryContext } from './useDesignerDnd';
import type { ElementPlacerDndExtension } from './ElementPlacer';

// Re-export composable pieces so consumers can build their own arrangement
// (e.g. tabs, alternative sidebars) without reaching into legacy folders.
export { LayoutDesignerCanvas, LayoutDesignerBottomBar };
export { LayoutDesignerPaletteSidebar as LayoutDesignerPalette };
export { LayoutDesignerSidebar as LayoutDesignerSettings };

/**
 * New-architecture LayoutDesigner.
 *
 * Composition:
 *   <LayoutDesignerProvider>
 *     <LayoutDesignerSync />               // mirrors layout state into outer DesignerSave
 *     <DesignerDndShell>                   // single DndContext for layout + placer drags
 *       {children ?? <LayoutDesignerEditor/>}
 *     </DesignerDndShell>
 *   </LayoutDesignerProvider>
 *
 * `children` mounts inside the DndContext so consumers (e.g. ElementPlacer +
 * its palette) share one DnD world with the canvas.
 */

const EMPTY_ROOT: ILayoutRegion = {
    id: 'root',
    layout: 'stack',
    gap: 'md',
    elements: [],
};

export interface LayoutDesignerProps {
    /** Hid of an existing layout to edit. Mutually exclusive with `createTemplate`. */
    hid?: string;
    /** When true, start with an empty template; the new layout is `kind: 'create'`. */
    createTemplate?: boolean;
    /** Optional preloaded layout (skips fetch). */
    data?: ILayout;
    /** Optional preloaded schema (skips fetch). */
    schema?: ISchema;
    /**
     * Optional children rendered inside the DndContext in place of the default
     * `<LayoutDesignerEditor />`. Use this to compose ElementPlacer (or other
     * context-providers) around the editor while still sharing one DnD world.
     */
    children?: React.ReactNode;
}

export default function LayoutDesigner({ hid, createTemplate, data, schema, children }: LayoutDesignerProps) {
    const layoutQuery = useConfiguration<ILayout>(hid && !data ? `/layouts/${hid}` : undefined);
    const schemaQuery = useConfiguration<{ schema: ISchema }>(schema ? undefined : '/layouts/schema');

    const resolvedSchema = schema ?? schemaQuery.data?.schema;
    const resolvedData = data ?? layoutQuery.data;

    if (!resolvedSchema) return <LoadingConfiguration />;
    if (hid && !resolvedData) return <LoadingConfiguration />;

    const isNew = !hid && !!createTemplate;
    const initial = resolvedData ? unfreezeForDesigner(resolvedData) : undefined;

    return (
        <LayoutDesignerProvider
            key={hid ?? '__new'}
            root={initial?.root ?? EMPTY_ROOT}
            name={initial?.name ?? ''}
            label={initial?.label ?? ''}
            bundle={initial?.bundle ?? ''}
            template={initial?.template ?? createTemplate}
            _hid={initial?._hid ? String(initial._hid) : undefined}
            layoutSchema={resolvedSchema}
        >
            <LayoutDesignerSync isNew={isNew} initialHid={hid} />
            <DesignerDndShell>{children ?? <LayoutDesignerEditor />}</DesignerDndShell>
        </LayoutDesignerProvider>
    );
}

// ── DnD shell ─────────────────────────────────────────────────────────

/**
 * Single DndContext spanning layout + placer drags. Mounted by `LayoutDesigner`
 * (and exported in case a consumer composes the provider stack manually).
 */
export function DesignerDndShell({ children }: { children: React.ReactNode }) {
    // The ref is created here so descendants (e.g. <ElementPlacer />) can register
    // their DnD extensions into it. `useDesignerDnd` reads `placerRef.current` at
    // drop-time, which works even though the placer mounts below the shell.
    const placerRef = useRef<ElementPlacerDndExtension | null>(null);
    return (
        <PlacerRegistryContext.Provider value={placerRef}>
            <DesignerDndShellInner>{children}</DesignerDndShellInner>
        </PlacerRegistryContext.Provider>
    );
}

function DesignerDndShellInner({ children }: { children: React.ReactNode }) {
    const { sensors, collisionDetection, handleDragStart, handleDragEnd, activeDragData, setActiveDragData } = useDesignerDnd();
    // Cmd+Z / Cmd+Shift+Z routes to placer first (when mounted + has past),
    // otherwise to the layout store. Replaces the layout-only shortcut hook.
    useDesignerHistoryShortcuts();
    return (
        <DndContext
            sensors={sensors}
            collisionDetection={collisionDetection}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
            onDragCancel={() => setActiveDragData(null)}
        >
            {children}
            <DragOverlay>
                {activeDragData && (
                    <Box
                        sx={{
                            px: 2,
                            py: 0.5,
                            bgcolor: 'background.paper',
                            boxShadow: 3,
                            borderRadius: 1,
                            display: 'flex',
                            alignItems: 'center',
                            gap: 1,
                        }}
                    >
                        <Chip
                            label={
                                activeDragData.type === 'palette'
                                    ? ELEMENT_TYPE_LABELS[activeDragData.elementType as LayoutElementType]
                                    : activeDragData.elementKey
                                        ? ELEMENT_TYPE_LABELS[activeDragData.elementKey as LayoutElementType]
                                        : (activeDragData.label as string) ?? 'Element'
                            }
                            size="small"
                            color="primary"
                        />
                    </Box>
                )}
            </DragOverlay>
        </DndContext>
    );
}

// ── Sync to outer DesignerSave ───────────────────────────────────────

/**
 * Watches the layout designer's data fields and pushes a `layout` ChangeOp
 * into the outer `<DesignerSave>` on every meaningful change. Selection /
 * schema toggles do not trigger pushes (deps list intentionally excludes them).
 */
export function LayoutDesignerSync({ isNew, initialHid }: { isNew: boolean; initialHid?: string }) {
    const { root, name, label, bundle } = useLayoutDesignerState();
    const { pushChange } = useDesignerSave();
    const tempHidRef = useRef<string>(
        isNew ? `__tmp_layout_${Math.floor(Math.random() * 1e9).toString(36)}` : '',
    );
    const skipFirstRef = useRef(true);

    useEffect(() => {
        if (skipFirstRef.current) {
            skipFirstRef.current = false;
            return;
        }
        const data = { root, name, label, bundle };
        if (isNew) {
            pushChange({ type: 'layout', op: { kind: 'create', tempHid: tempHidRef.current, data } });
        } else if (initialHid) {
            pushChange({ type: 'layout', op: { kind: 'update', hid: initialHid, data } });
        }
    }, [root, name, label, bundle, isNew, initialHid, pushChange]);

    return null;
}

// ── Editor (Canvas + Sidebars; no DndContext — that's handled by DesignerDndShell) ──

const WrapperBox = styled(Box)(({ theme }) => ({
    margin: theme.spacing(-2),
    height: `calc(100% + ${theme.spacing(4)})`,
}));

export function LayoutDesignerEditor() {
    return (
        <SidebarRight
            id="layoutDesignerSettings"
            open={true}
            sidebar={
                <Box onMouseDown={(e) => e.stopPropagation()}>
                    <LayoutDesignerSidebar />
                </Box>
            }
        >
            <WrapperBox>
                <Box sx={{ display: 'flex', height: '100%' }}>
                    <Box
                        sx={{
                            width: 260,
                            minWidth: 260,
                            borderRight: 1,
                            borderColor: 'divider',
                            overflow: 'auto',
                            bgcolor: 'background.paper',
                        }}
                        onMouseDown={(e) => e.stopPropagation()}
                    >
                        <LayoutDesignerPaletteSidebar />
                    </Box>
                    <Box sx={{ display: 'flex', flexDirection: 'column', flexGrow: 1, minWidth: 0 }}>
                        <Box sx={{ flexGrow: 1, overflow: 'auto' }}>
                            <LayoutDesignerCanvas />
                        </Box>
                        <LayoutDesignerBottomBar />
                    </Box>
                </Box>
            </WrapperBox>
        </SidebarRight>
    );
}
