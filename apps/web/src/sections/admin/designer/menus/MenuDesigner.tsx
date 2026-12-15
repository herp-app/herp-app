import type { IMenu, IPersona, ISchema } from 'herp-types';
import { Icon } from "herp-ui";
import { useCallback, useMemo, useRef, useState } from 'react';
import {
    DndContext,
    closestCenter,
    pointerWithin,
    KeyboardSensor,
    PointerSensor,
    useSensor,
    useSensors,
    type DragEndEvent,
    type DragMoveEvent,
    type CollisionDetection,
    type Active,
    type Over,
    DragOverlay,
} from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import Section from '../../../../ui/section/Section';
import SectionHeader from '../../../../ui/section/SectionHeader';
import SectionContent from '../../../../ui/section/SectionContent';
import SidebarRight from '../../../../ui/SidebarRight';
import useConfiguration from '../../../../utils/useConfiguration';
import LoadingConfiguration from '../../../../ui/loadingIndicators/LoadingConfiguration';
import { queryClient } from '../../../../Initializer';
import {
    MenuDesignerProvider,
    useMenuDesignerKeyboardShortcuts,
    useMenuDesignerState,
    useMenuDesignerDispatch,
} from './MenuDesignerContext';
import MenuDesignerPersonaList from './MenuDesignerPersonaList';
import MenuDesignerTree from './MenuDesignerTree';
import MenuDesignerActions from './MenuDesignerActions';
import MenuDesignerBottomBar from './MenuDesignerBottomBar';
import MenuDesignerSidebar from './MenuDesignerSidebar';
import useMenuDesignerSave from './useMenuDesignerSave';
import MenuDesignerSaveModal from './MenuDesignerSaveModal';
import T from '../../../../components/translation/Translation';
import { getHid } from '../../../../utils/helper';
import { DesignerSaveButton, DesignerToolbar } from '../_shared/toolbar/DesignerToolbar';
import { personaColorValue } from '../../../../components/app/PersonaSwitcher';
import frame from '../_shared/frame/DesignerFrame.module.css';
import styles from './MenuDesigner.module.css';

/**
 * @file Menu designer: personas and their menu trees with drag-and-drop, edit sidebars and save.
 * The frame, drag preview and drop line are on herp-ui.
 */

type Props = {
    predefinedPersonas?: IPersona[];
    predefinedMenus?: IMenu[];
    onSave?: () => void;
};

export default function MenuDesigner(props: Props) {
    const [reloadKey, setReloadKey] = useState(0);

    const { data: personas } = useConfiguration<IPersona[]>('/personas');
    const { data: menus } = useConfiguration<IMenu[]>('/menus');
    const { data: menuSchemaResponse } = useConfiguration<{ schema: ISchema }>('/menus/schema');
    const { data: personaSchemaResponse } = useConfiguration<{ schema: ISchema }>('/personas/schema');

    const loadedPersonas = props.predefinedPersonas ?? personas;
    const loadedMenus = props.predefinedMenus ?? menus;

    const handleSaveComplete = useCallback(() => {
        Promise.all([
            queryClient.invalidateQueries({ queryKey: ['/personas'] }),
            queryClient.invalidateQueries({ queryKey: ['/menus'] }),
        ]).then(() => {
            setReloadKey(k => k + 1);
        });
        props.onSave?.();
    }, [props.onSave]);

    if (!loadedPersonas || !loadedMenus || !menuSchemaResponse?.schema || !personaSchemaResponse?.schema) {
        return <LoadingConfiguration />;
    }

    return (
        <MenuDesignerProvider
            key={reloadKey}
            personas={loadedPersonas}
            menus={loadedMenus}
            menuSchema={menuSchemaResponse?.schema}
            personaSchema={personaSchemaResponse?.schema}
        >
            <MenuDesignerUi
                originalPersonas={loadedPersonas}
                originalMenus={loadedMenus}
                onSaveComplete={handleSaveComplete}
            />
        </MenuDesignerProvider>
    );
}


function MenuDesignerUi({
    originalPersonas,
    originalMenus,
    onSaveComplete,
}: {
    originalPersonas: IPersona[];
    originalMenus: IMenu[];
    onSaveComplete: () => void;
}) {
    const { selectedPersonaId, personas, menus, menuErrors } = useMenuDesignerState();
    const dispatch = useMenuDesignerDispatch();
    const selectedPersona = personas.find(p => p._hid === selectedPersonaId);
    const [activeId, setActiveId] = useState<string | null>(null);
    const [dropIndicator, setDropIndicator] = useState<{
        y: number; x: number; width: number;
        parentId: string; index: number; depth: number;
    } | null>(null);
    const lastIndicatorRef = useRef<string>('');

    // Register keyboard shortcuts
    useMenuDesignerKeyboardShortcuts();

    const { save, saveState, resetSave } = useMenuDesignerSave(
        originalPersonas,
        originalMenus,
        onSaveComplete,
    );

    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
        useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
    );

    // Prioritize delete zone and persona drops, then fall back to closestCenter for menu sorting
    const personaIdSet = useMemo(() => new Set(personas.map(p => getHid(p._hid))), [personas]);
    const collisionDetection: CollisionDetection = useCallback((args) => {
        const pointerCollisions = pointerWithin(args);
        const deleteZone = pointerCollisions.find(c => c.id === 'delete-zone');
        if (deleteZone) return [deleteZone];
        const personaHit = pointerCollisions.find(c => personaIdSet.has(String(c.id)));
        if (personaHit) return [personaHit];
        return closestCenter(args);
    }, [personaIdSet]);

    // Compute drop position from pointer: Y = before/after, X = depth
    const computeMenuDrop = useCallback((
        active: Active, over: Over, delta: { x: number; y: number }, activatorEvent: Event,
    ) => {
        const activeIdStr = String(active.id);
        const overIdStr = String(over.id);
        const activeMenu = menus.find(m => m._hid === activeIdStr);
        const overMenu = menus.find(m => m._hid === overIdStr);
        if (!activeMenu || !overMenu) return null;

        const overDepth: number = (over.data.current as Record<string, unknown>)?.depth as number ?? 0;
        const personaPrimaryMenu = selectedPersona?.primaryMenu?.toString() ?? '';

        // Pointer position
        const pointerX = (activatorEvent as PointerEvent).clientX + delta.x;
        const pointerY = (activatorEvent as PointerEvent).clientY + delta.y;

        // Above or below the over item center
        const overRect = over.rect;
        const isBelow = pointerY >= overRect.top + overRect.height / 2;

        // Target depth from pointer X position
        const depthUnit = 16;
        const rawDepth = Math.max(0, Math.round((pointerX - overRect.left - 8) / depthUnit));
        const maxDepth = isBelow ? overDepth + 1 : overDepth;
        const targetDepth = Math.max(0, Math.min(rawDepth, maxDepth));

        let parentId: string;
        let index: number;

        if (targetDepth === overDepth + 1 && isBelow) {
            // Make child of over item
            parentId = overMenu._hid;
            index = 0;
        } else {
            // Walk up to ancestor at targetDepth
            let ancestor = overMenu;
            let ancestorDepth = overDepth;
            while (ancestorDepth > targetDepth && ancestor.parent) {
                const parent = menus.find(m => m._hid === ancestor.parent);
                if (!parent) break;
                ancestor = parent;
                ancestorDepth--;
            }

            parentId = ancestor.parent ?? personaPrimaryMenu;
            const siblings = menus
                .filter(m => m.parent === parentId && m._hid !== activeMenu._hid && !m.hiddenInLeftSidebar)
                .sort((a, b) => (a.weight ?? 0) - (b.weight ?? 0));
            const ancestorIndex = siblings.findIndex(m => m._hid === ancestor._hid);

            if (isBelow) {
                index = ancestorIndex >= 0 ? ancestorIndex + 1 : siblings.length;
            } else {
                index = ancestorIndex >= 0 ? ancestorIndex : 0;
            }
        }

        // Indicator line position
        const indicatorY = isBelow ? overRect.bottom : overRect.top;
        const indicatorX = overRect.left + (1 + targetDepth * 2) * 8;
        const indicatorWidth = overRect.right - indicatorX;

        return { parentId, index, depth: targetDepth, y: indicatorY, x: indicatorX, width: indicatorWidth };
    }, [menus, selectedPersona]);

    const handleDragMove = useCallback((event: DragMoveEvent) => {
        if (!event.over) { setDropIndicator(null); return; }
        const overIdStr = String(event.over.id);
        // Only show indicator for menu items
        if (personaIdSet.has(overIdStr) || overIdStr === 'delete-zone') {
            setDropIndicator(null);
            return;
        }
        const result = computeMenuDrop(event.active, event.over, event.delta, event.activatorEvent);
        if (!result) { setDropIndicator(null); return; }
        // Throttle re-renders: only update if values changed
        const key = `${result.depth}:${result.parentId}:${result.index}:${Math.round(result.y)}`;
        if (key !== lastIndicatorRef.current) {
            lastIndicatorRef.current = key;
            setDropIndicator(result);
        }
    }, [computeMenuDrop, personaIdSet]);

    const handleDragEnd = (event: DragEndEvent) => {
        // Capture the last shown indicator before clearing — drop must match preview
        const lastDrop = dropIndicator;
        setActiveId(null);
        setDropIndicator(null);
        lastIndicatorRef.current = '';
        const { active, over } = event;
        if (!over) return;

        const activeIdStr = String(active.id);
        const overIdStr = String(over.id);

        // Drop on delete zone
        if (overIdStr === 'delete-zone') {
            const isPersona = personas.some(p => getHid(p._hid) === activeIdStr);
            if (isPersona) {
                dispatch({ type: "PERSONA_DELETE", id: activeIdStr });
            } else {
                dispatch({ type: "MENU_DELETE", id: activeIdStr });
            }
            return;
        }

        if (activeIdStr === overIdStr) return;

        // Persona reorder
        const sortedPersonas = [...personas].sort((a, b) => (a.weight ?? 0) - (b.weight ?? 0));
        const fromPersonaIdx = sortedPersonas.findIndex(p => getHid(p._hid) === activeIdStr);
        const toPersonaIdx = sortedPersonas.findIndex(p => getHid(p._hid) === overIdStr);
        if (fromPersonaIdx >= 0 && toPersonaIdx >= 0) {
            dispatch({ type: "PERSONA_REORDER", fromIndex: fromPersonaIdx, toIndex: toPersonaIdx });
            return;
        }

        // Menu dropped on a persona → move to that persona's root
        const activeMenu = menus.find(m => m._hid === activeIdStr);
        const overPersona = personas.find(p => getHid(p._hid) === overIdStr);
        if (activeMenu && overPersona) {
            const targetRoot = overPersona.primaryMenu.toString();
            const siblings = menus
                .filter(m => m.parent === targetRoot && m._hid !== activeMenu._hid)
                .sort((a, b) => (a.weight ?? 0) - (b.weight ?? 0));

            dispatch({
                type: "MENU_MOVE",
                menuId: activeMenu._hid,
                newParent: targetRoot,
                newIndex: siblings.length,
            });
            dispatch({ type: "SELECT_PERSONA", id: overIdStr });
            return;
        }

        // Menu reorder / reparent — use the last shown indicator position
        if (lastDrop) {
            dispatch({
                type: "MENU_MOVE",
                menuId: activeIdStr,
                newParent: lastDrop.parentId,
                newIndex: lastDrop.index,
            });
        }
    };

    const activeMenu = activeId ? menus.find(m => m._hid === activeId) : null;
    const activePersona = activeId ? personas.find(p => getHid(p._hid) === activeId) : null;

    return (
        <Section>
            <SectionHeader
                title="Menu Designer"
                actions={
                    <DesignerToolbar>
                        <DesignerSaveButton onClick={save} disabled={Object.keys(menuErrors).length > 0} />
                    </DesignerToolbar>
                }
            />
            <SectionContent>
                <DndContext
                    sensors={sensors}
                    collisionDetection={collisionDetection}
                    onDragStart={({ active }) => setActiveId(String(active.id))}
                    onDragMove={handleDragMove}
                    onDragEnd={handleDragEnd}
                    onDragCancel={() => { setActiveId(null); setDropIndicator(null); lastIndicatorRef.current = ''; }}
                >
                    {/* The shared designer frame: the work area and the sidebar reach the header and the
                        page edges, like in the form, display and dashboard designers. */}
                    <div className={frame.body}>
                    <div className={frame.main}>
                    <SidebarRight
                        id="menuDesignerSidebar"
                        open={true}
                        sidebar={
                            <div onMouseDown={e => e.stopPropagation()}>
                                <MenuDesignerSidebar />
                            </div>
                        }
                    >
                        <div className={styles.body}>
                            <div className={styles.columns}>
                                <MenuDesignerPersonaList />
                                <div className={styles.tree}>
                                    {selectedPersona ? (
                                        <MenuDesignerTree personaPrimaryMenu={selectedPersona.primaryMenu} />
                                    ) : (
                                        <div className={styles.empty}>
                                            <T>Select a persona to view its menu tree.</T>
                                        </div>
                                    )}
                                </div>
                                <MenuDesignerActions />
                            </div>
                            <MenuDesignerBottomBar />
                        </div>
                    </SidebarRight>
                    </div>
                    </div>
                    <DragOverlay>
                        {(activeMenu || activePersona) && (
                            <div className={frame.dragOverlay}>
                                {(activeMenu?.icon || activePersona?.icon) && (
                                    <Icon
                                        name={activeMenu?.icon ?? activePersona?.icon ?? ''}
                                        size="lg"
                                        style={activePersona ? { color: personaColorValue(activePersona.color) } : undefined}
                                    />
                                )}
                                {activeMenu?.label ?? activePersona?.label}
                            </div>
                        )}
                    </DragOverlay>
                    {dropIndicator && (
                        <div
                            className={styles.dropLine}
                            style={{ top: dropIndicator.y - 1, left: dropIndicator.x, width: dropIndicator.width }}
                        />
                    )}
                </DndContext>
            </SectionContent>

            <MenuDesignerSaveModal
                open={saveState.phase !== 'idle'}
                saveState={saveState}
                onClose={resetSave}
            />
        </Section>
    );
}
