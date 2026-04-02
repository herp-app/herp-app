import { useCallback, useRef, useState } from "react";
import { Box, styled } from "@mui/material";
import { useDrag } from "react-use-gesture";
import {
    DndContext,
    closestCenter,
    PointerSensor,
    useSensor,
    useSensors,
    type DragEndEvent,
    type DragOverEvent,
    type DragStartEvent,
    DragOverlay,
} from "@dnd-kit/core";
import { useTabState, useTabDispatch } from "./TabContext";
import TabPanel from "./TabPanel";
import Icon from "../../ui/Icon";

const Container = styled(Box)({
    display: "flex",
    flexDirection: "row",
    height: "100%",
    width: "100%",
    overflow: "hidden",
});

const PanelWrapper = styled(Box)({
    height: "100%",
    minWidth: 0,
    overflow: "hidden",
});

const SplitDivider = styled(Box)(({ theme }) => ({
    width: 5,
    cursor: "ew-resize",
    flexShrink: 0,
    backgroundColor: "transparent",
    borderLeft: `1px solid ${theme.palette.divider}`,
    transition: "background-color 0.15s",
    "&:hover": {
        backgroundColor: theme.palette.action.hover,
    },
}));

const DragPreviewTab = styled(Box)(({ theme }) => ({
    display: "flex",
    alignItems: "center",
    gap: 6,
    padding: "0 12px",
    height: 36,
    fontSize: 13,
    whiteSpace: "nowrap",
    backgroundColor: theme.palette.background.paper,
    border: `1px solid ${theme.palette.divider}`,
    borderBottom: `2px solid ${theme.palette.primary.main}`,
    borderRadius: 4,
    boxShadow: theme.shadows[4],
    userSelect: "none",
    pointerEvents: "none",
}));

/** Clear all data-drop attributes from tab elements */
function clearDropIndicators() {
    document.querySelectorAll("[data-drop]").forEach(el => {
        el.removeAttribute("data-drop");
    });
}

export default function SplitContainer() {
    const state = useTabState();
    const dispatch = useTabDispatch();
    const startSizesRef = useRef<Record<string, number>>({});

    // Only the overlay content needs React state (set once on drag start)
    const [dragPreview, setDragPreview] = useState<{ label: string; icon?: string } | null>(null);
    const dragSourceRef = useRef<{ tabId: string; panelId: string } | null>(null);

    const panels = state.panels;

    const sensors = useSensors(
        useSensor(PointerSensor, {
            activationConstraint: { distance: 5 },
        })
    );

    const handleDragStart = useCallback((event: DragStartEvent) => {
        const data = event.active.data.current as { tabId: string; panelId: string; label: string; icon?: string } | undefined;
        if (data) {
            dragSourceRef.current = { tabId: data.tabId, panelId: data.panelId };
            setDragPreview({ label: data.label, icon: data.icon });
        }
    }, []);

    const handleDragOver = useCallback((event: DragOverEvent) => {
        clearDropIndicators();

        const { over } = event;
        if (!over || !dragSourceRef.current) return;

        const source = dragSourceRef.current;
        const overData = over.data.current as { panelId?: string; tabId?: string } | undefined;
        const targetPanelId = overData?.panelId;
        const isCrossPanel = targetPanelId && targetPanelId !== source.panelId;

        if (overData?.tabId && overData.tabId !== source.tabId && !isCrossPanel) {
            // Within-panel reorder: use index comparison
            const overEl = document.querySelector(`[data-tab-id="${overData.tabId}"]`) as HTMLElement | null;
            if (!overEl) return;
            const panelTabs = state.tabs.filter(t => t.panelId === source.panelId);
            const dragIdx = panelTabs.findIndex(t => t.id === source.tabId);
            const overIdx = panelTabs.findIndex(t => t.id === overData.tabId);
            overEl.setAttribute("data-drop", dragIdx < overIdx ? "right" : "left");
        } else if (isCrossPanel) {
            // Cross-panel: find nearest tab using pointer position
            const tabbar = document.querySelector(`[data-tabbar-panel="${targetPanelId}"]`);
            if (!tabbar) return;
            const tabEls = Array.from(tabbar.querySelectorAll("[data-tab-id]")) as HTMLElement[];
            if (tabEls.length === 0) return;

            const pointerX = (event.activatorEvent as PointerEvent).clientX + (event.delta?.x ?? 0);

            // Find which tab the pointer is closest to and determine side
            let bestEl = tabEls[tabEls.length - 1];
            let bestSide: "left" | "right" = "right";

            for (const el of tabEls) {
                const rect = el.getBoundingClientRect();
                if (pointerX < rect.left + rect.width / 2) {
                    bestEl = el;
                    bestSide = "left";
                    break;
                }
            }

            bestEl.setAttribute("data-drop", bestSide);
        }
    }, [state.tabs]);

    const handleDragEnd = useCallback((event: DragEndEvent) => {
        clearDropIndicators();
        setDragPreview(null);

        const { active, over } = event;
        const source = dragSourceRef.current;
        dragSourceRef.current = null;

        if (!over || !source || active.id === over.id) return;

        const overData = over.data.current as { panelId?: string; tabId?: string } | undefined;
        const targetPanelId = overData?.panelId ?? source.panelId;

        if (targetPanelId === source.panelId) {
            const panelTabs = state.tabs.filter(t => t.panelId === source.panelId);
            const oldIndex = panelTabs.findIndex(t => t.id === active.id);
            const newIndex = panelTabs.findIndex(t => t.id === over.id);

            if (oldIndex !== -1 && newIndex !== -1 && oldIndex !== newIndex) {
                dispatch({
                    type: "TAB_REORDER",
                    tabId: source.tabId,
                    newIndex,
                });
            }
        } else {
            dispatch({
                type: "TAB_MOVE_TO_PANEL",
                tabId: source.tabId,
                targetPanelId,
                insertIndex: 0,
            });
        }
    }, [state.tabs, dispatch]);

    const handleDragCancel = useCallback(() => {
        clearDropIndicators();
        setDragPreview(null);
        dragSourceRef.current = null;
    }, []);

    // Split divider drag
    const bind = useDrag(({ first, movement: [mx] }) => {
        if (panels.length < 2) return;

        if (first) {
            startSizesRef.current = {};
            for (const p of panels) {
                startSizesRef.current[p.id] = p.size;
            }
        }

        const totalPercent = panels.reduce((sum, p) => sum + (startSizesRef.current[p.id] ?? p.size), 0);

        const containerEl = document.querySelector("[data-split-container]") as HTMLElement | null;
        if (!containerEl) return;
        const containerWidth = containerEl.offsetWidth;
        if (containerWidth === 0) return;

        const deltaPercent = (mx / containerWidth) * totalPercent;
        const left = panels[0];
        const right = panels[1];
        const leftStart = startSizesRef.current[left.id] ?? left.size;
        const rightStart = startSizesRef.current[right.id] ?? right.size;

        const minSize = 15;
        let newLeft = leftStart + deltaPercent;
        let newRight = rightStart - deltaPercent;

        if (newLeft < minSize) { newLeft = minSize; newRight = totalPercent - minSize; }
        if (newRight < minSize) { newRight = minSize; newLeft = totalPercent - minSize; }

        dispatch({
            type: "PANEL_RESIZE",
            sizes: { [left.id]: newLeft, [right.id]: newRight },
        });
    });

    return (
        <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={handleDragStart}
            onDragOver={handleDragOver}
            onDragEnd={handleDragEnd}
            onDragCancel={handleDragCancel}
        >
            <Container data-split-container>
                {panels.map((panel, index) => (
                    <Box key={panel.id} sx={{ display: "contents" }}>
                        {index > 0 && !state.maximizedPanelId && (
                            <SplitDivider {...bind()} />
                        )}
                        <PanelWrapper
                            sx={{
                                flex: `${panel.size} 0 0%`,
                            }}
                        >
                            <TabPanel
                                panelId={panel.id}
                                isActive={panel.id === state.activePanelId}
                            />
                        </PanelWrapper>
                    </Box>
                ))}
            </Container>
            <DragOverlay dropAnimation={null}>
                {dragPreview ? (
                    <DragPreviewTab>
                        {dragPreview.icon && (
                            <Box component="span" sx={{ fontSize: 16, display: "flex", alignItems: "center" }}>
                                <Icon>{dragPreview.icon}</Icon>
                            </Box>
                        )}
                        {dragPreview.label}
                    </DragPreviewTab>
                ) : null}
            </DragOverlay>
        </DndContext>
    );
}
