import type { ITab } from "./ITab";
import { getTabMenuHid } from "./ITab";
import { useSetAtom } from "jotai";
import { tabAtom, useTabsForPanel, useActiveTabForPanel } from "./TabContext";
import { useAtomValue } from "jotai";
import { menusAtom } from "../../components/menus/MenuContext";
import { Box, IconButton, styled } from "@mui/material";
import Icon from "../../ui/Icon";
import CloseIcon from "@mui/icons-material/Close";
import { useT } from "../../components/translation/Translation";
import { useSortable, SortableContext, horizontalListSortingStrategy } from "@dnd-kit/sortable";
import { useDroppable } from "@dnd-kit/core";

type Props = {
    panelId: string;
    panelHasFocus: boolean;
};

const TabBarContainer = styled(Box)(({ theme }) => ({
    display: "flex",
    alignItems: "stretch",
    minHeight: 36,
    maxHeight: 36,
    backgroundColor: theme.palette.background.default,
    borderBottom: `1px solid ${theme.palette.divider}`,
    overflowX: "auto",
    overflowY: "hidden",
    scrollbarWidth: "thin",
    position: "relative",
    "&::-webkit-scrollbar": {
        height: 3,
    },
    "&::-webkit-scrollbar-thumb": {
        backgroundColor: theme.palette.divider,
    },
}));

const TabStyled = styled(Box, {
    shouldForwardProp: (prop) => prop !== "active" && prop !== "panelHasFocus",
})<{ active?: boolean; panelHasFocus?: boolean }>(({ theme, active, panelHasFocus }) => ({
    display: "flex",
    alignItems: "center",
    gap: 6,
    padding: "0 8px 0 12px",
    minWidth: 0,
    maxWidth: 200,
    cursor: "grab",
    whiteSpace: "nowrap",
    fontSize: 13,
    userSelect: "none",
    position: "relative",
    borderRight: `1px solid ${theme.palette.divider}`,
    backgroundColor: active ? theme.palette.background.paper : "transparent",
    borderBottom: active
        ? `2px solid ${panelHasFocus ? theme.palette.primary.main : theme.palette.action.disabled}`
        : "2px solid transparent",
    color: active ? theme.palette.text.primary : theme.palette.text.secondary,
    "&[data-dragging='true']": {
        opacity: 0.4,
    },
    "&:hover": {
        backgroundColor: active ? theme.palette.background.paper : theme.palette.action.hover,
    },
    "& .tab-close": {
        opacity: active ? 0.7 : 0,
        transition: "opacity 0.15s",
    },
    "&:hover .tab-close": {
        opacity: 0.7,
    },
    // Drop indicators via data attributes — no React re-renders needed
    "&[data-drop='left']::before": {
        content: '""',
        position: "absolute",
        left: -1,
        top: 0,
        bottom: 0,
        width: 2,
        backgroundColor: theme.palette.primary.main,
        zIndex: 1,
    },
    "&[data-drop='right']::after": {
        content: '""',
        position: "absolute",
        right: -1,
        top: 0,
        bottom: 0,
        width: 2,
        backgroundColor: theme.palette.primary.main,
        zIndex: 1,
    },
}));

const TabLabel = styled("span")({
    overflow: "hidden",
    textOverflow: "ellipsis",
    flexShrink: 1,
    minWidth: 0,
});

function DraggableTab({
    tab,
    isActive,
    panelHasFocus,
    panelId,
    label,
    icon,
    onClose,
    onActivate,
    onDoubleClick,
    canClose,
}: {
    tab: ITab;
    isActive: boolean;
    panelHasFocus: boolean;
    panelId: string;
    label: string;
    icon?: string;
    onClose: (e: React.MouseEvent, tabId: string) => void;
    onActivate: (tabId: string) => void;
    onDoubleClick: () => void;
    canClose: boolean;
}) {
    const {
        attributes,
        listeners,
        setNodeRef,
        isDragging,
    } = useSortable({
        id: tab.id,
        data: { panelId, tabId: tab.id, label, icon },
        transition: null,
    });

    return (
        <TabStyled
            ref={setNodeRef}
            active={isActive}
            panelHasFocus={panelHasFocus}
            data-tab-id={tab.id}
            data-dragging={isDragging || undefined}
            onClick={() => onActivate(tab.id)}
            onDoubleClick={onDoubleClick}
            {...attributes}
            {...listeners}
        >
            {icon && (
                <Box component="span" sx={{ fontSize: 16, display: "flex", alignItems: "center" }}>
                    <Icon>{icon}</Icon>
                </Box>
            )}
            <TabLabel>{label}</TabLabel>
            {canClose && <IconButton
                className="tab-close"
                size="small"
                onClick={(e) => onClose(e, tab.id)}
                onPointerDown={(e) => e.stopPropagation()}
                sx={{ padding: "2px", ml: "auto" }}
            >
                <CloseIcon sx={{ fontSize: 14 }} />
            </IconButton>}
        </TabStyled>
    );
}

export default function TabBar({ panelId, panelHasFocus }: Props) {
    const tabs = useTabsForPanel(panelId);
    const activeTab = useActiveTabForPanel(panelId);
    const dispatch = useSetAtom(tabAtom);
    const menus = useAtomValue(menusAtom);
    // The last remaining tab (across all panels) must not be closable — the
    // workspace always keeps one tab open.
    const totalTabs = useAtomValue(tabAtom).tabs.length;
    const t = useT();

    const { setNodeRef: setDropRef } = useDroppable({
        id: `tabbar-${panelId}`,
        data: { panelId },
    });

    if (tabs.length === 0) return null;

    const getTabLabel = (tab: ITab): string => {
        if (tab.label) return tab.label;
        const menu = menus.find(m => m._hid === getTabMenuHid(tab));
        return t(menu?.label ?? "Tab");
    };

    const getTabIcon = (tab: ITab): string | undefined => {
        const menu = menus.find(m => m._hid === getTabMenuHid(tab));
        return menu?.icon;
    };

    const onTabClose = (e: React.MouseEvent, tabId: string) => {
        e.stopPropagation();
        dispatch({ type: "TAB_CLOSE", tabId });
    };

    const onTabActivate = (tabId: string) => {
        dispatch({ type: "TAB_ACTIVATE", tabId });
    };

    const onTabDoubleClick = () => {
        dispatch({ type: "PANEL_TOGGLE_MAXIMIZE", panelId });
    };

    return (
        <TabBarContainer ref={setDropRef} data-tabbar-panel={panelId}>
            <SortableContext
                items={tabs.map(t => t.id)}
                strategy={horizontalListSortingStrategy}
            >
                {tabs.map((tab) => (
                    <DraggableTab
                        key={tab.id}
                        tab={tab}
                        isActive={tab.id === activeTab?.id}
                        panelHasFocus={panelHasFocus}
                        panelId={panelId}
                        label={getTabLabel(tab)}
                        icon={getTabIcon(tab)}
                        onClose={onTabClose}
                        onActivate={onTabActivate}
                        onDoubleClick={onTabDoubleClick}
                        canClose={totalTabs > 1}
                    />
                ))}
            </SortableContext>
        </TabBarContainer>
    );
}
