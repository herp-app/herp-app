import { useRef } from "react";
import { Box, styled } from "@mui/material";
import { useDrag } from "react-use-gesture";
import {
    DndContext,
    closestCenter,
    PointerSensor,
    useSensor,
    useSensors,
    type DragEndEvent,
} from "@dnd-kit/core";
import { useTabState, useTabDispatch } from "./TabContext";
import TabPanel from "./TabPanel";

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

export default function SplitContainer() {
    const state = useTabState();
    const dispatch = useTabDispatch();
    const startSizesRef = useRef<Record<string, number>>({});

    const panels = state.panels;

    // DnD sensors — require 5px distance before starting drag to allow click-through
    const sensors = useSensors(
        useSensor(PointerSensor, {
            activationConstraint: { distance: 5 },
        })
    );

    const handleDragEnd = (event: DragEndEvent) => {
        const { active, over } = event;
        if (!over || active.id === over.id) return;

        const activeData = active.data.current as { panelId: string; tabId: string } | undefined;
        if (!activeData) return;

        const overData = over.data.current as { panelId?: string; tabId?: string } | undefined;

        // Determine target panel
        const targetPanelId = overData?.panelId ?? activeData.panelId;

        if (targetPanelId === activeData.panelId) {
            // Within-panel reorder
            const panelTabs = state.tabs.filter(t => t.panelId === activeData.panelId);
            const oldIndex = panelTabs.findIndex(t => t.id === active.id);
            const newIndex = panelTabs.findIndex(t => t.id === over.id);

            if (oldIndex !== -1 && newIndex !== -1 && oldIndex !== newIndex) {
                dispatch({
                    type: "TAB_REORDER",
                    tabId: activeData.tabId,
                    newIndex,
                });
            }
        } else {
            // Cross-panel move
            dispatch({
                type: "TAB_MOVE_TO_PANEL",
                tabId: activeData.tabId,
                targetPanelId,
                insertIndex: 0,
            });
        }
    };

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
            onDragEnd={handleDragEnd}
        >
            <Container data-split-container>
                {panels.map((panel, index) => {
                    const isMaximized = state.maximizedPanelId !== null;
                    const isThisMaximized = state.maximizedPanelId === panel.id;
                    const isHidden = isMaximized && !isThisMaximized;

                    return (
                        <Box key={panel.id} sx={{ display: "contents" }}>
                            {index > 0 && !isMaximized && (
                                <SplitDivider {...bind()} />
                            )}
                            <PanelWrapper
                                sx={{
                                    flex: `${panel.size} 0 0%`,
                                    display: isHidden ? "none" : "flex",
                                }}
                            >
                                <TabPanel
                                    panelId={panel.id}
                                    isActive={panel.id === state.activePanelId}
                                />
                            </PanelWrapper>
                        </Box>
                    );
                })}
            </Container>
        </DndContext>
    );
}
