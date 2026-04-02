import type { ITab } from "./ITab";
import { useTabDispatch, useTabsForPanel, useActiveTabForPanel } from "./TabContext";
import { useMenuState } from "../../components/menus/MenuContext";
import { Box, IconButton, styled } from "@mui/material";
import Icon from "../../ui/Icon";
import CloseIcon from "@mui/icons-material/Close";
import { useT } from "../../components/translation/Translation";
import { SortableContext, useSortable, horizontalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useDroppable } from "@dnd-kit/core";

type Props = {
    panelId: string;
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
    "&::-webkit-scrollbar": {
        height: 3,
    },
    "&::-webkit-scrollbar-thumb": {
        backgroundColor: theme.palette.divider,
    },
}));

const TabStyled = styled(Box, {
    shouldForwardProp: (prop) => prop !== "active" && prop !== "isDragging",
})<{ active?: boolean; isDragging?: boolean }>(({ theme, active, isDragging }) => ({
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
    borderRight: `1px solid ${theme.palette.divider}`,
    backgroundColor: active ? theme.palette.background.paper : "transparent",
    borderBottom: active ? `2px solid ${theme.palette.primary.main}` : "2px solid transparent",
    color: active ? theme.palette.text.primary : theme.palette.text.secondary,
    opacity: isDragging ? 0.5 : 1,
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
}));

const TabLabel = styled("span")({
    overflow: "hidden",
    textOverflow: "ellipsis",
    flexShrink: 1,
    minWidth: 0,
});

function SortableTab({
    tab,
    isActive,
    panelId,
    label,
    icon,
    onClose,
    onActivate,
    onDoubleClick,
}: {
    tab: ITab;
    isActive: boolean;
    panelId: string;
    label: string;
    icon?: string;
    onClose: (e: React.MouseEvent, tabId: string) => void;
    onActivate: (tabId: string) => void;
    onDoubleClick: () => void;
}) {
    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        transition,
        isDragging,
    } = useSortable({
        id: tab.id,
        data: { panelId, tabId: tab.id },
    });

    const style = {
        transform: CSS.Transform.toString(transform),
        transition,
    };

    return (
        <TabStyled
            ref={setNodeRef}
            style={style}
            active={isActive}
            isDragging={isDragging}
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
            <IconButton
                className="tab-close"
                size="small"
                onClick={(e) => onClose(e, tab.id)}
                onPointerDown={(e) => e.stopPropagation()}
                sx={{ padding: "2px", ml: "auto" }}
            >
                <CloseIcon sx={{ fontSize: 14 }} />
            </IconButton>
        </TabStyled>
    );
}

export default function TabBar({ panelId }: Props) {
    const tabs = useTabsForPanel(panelId);
    const activeTab = useActiveTabForPanel(panelId);
    const dispatch = useTabDispatch();
    const { menus } = useMenuState();
    const t = useT();

    // Make the entire tab bar a droppable zone for cross-panel drops
    const { setNodeRef: setDropRef } = useDroppable({
        id: `tabbar-${panelId}`,
        data: { panelId },
    });

    if (tabs.length === 0) return null;

    const getTabLabel = (tab: ITab): string => {
        if (tab.label) return tab.label;
        const menu = menus.find(m => m._hid === tab.menuHid);
        return t(menu?.label ?? "Tab");
    };

    const getTabIcon = (tab: ITab): string | undefined => {
        const menu = menus.find(m => m._hid === tab.menuHid);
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
        <TabBarContainer ref={setDropRef}>
            <SortableContext
                items={tabs.map(t => t.id)}
                strategy={horizontalListSortingStrategy}
            >
                {tabs.map((tab) => (
                    <SortableTab
                        key={tab.id}
                        tab={tab}
                        isActive={tab.id === activeTab?.id}
                        panelId={panelId}
                        label={getTabLabel(tab)}
                        icon={getTabIcon(tab)}
                        onClose={onTabClose}
                        onActivate={onTabActivate}
                        onDoubleClick={onTabDoubleClick}
                    />
                ))}
            </SortableContext>
        </TabBarContainer>
    );
}
