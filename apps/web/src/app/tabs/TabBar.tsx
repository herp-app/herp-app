import type { ITab } from "./ITab";
import { getTabMenuHid } from "./ITab";
import { useSetAtom } from "jotai";
import { runWillNavigateHooks, tabAtom, useTabsForPanel, useActiveTabForPanel } from "./TabContext";
import { useAtomValue } from "jotai";
import { menusAtom } from "../../components/menus/MenuContext";
import { Icon, IconButton } from "herp-ui";
import { useT } from "../../components/translation/Translation";
import { useSortable, SortableContext, horizontalListSortingStrategy } from "@dnd-kit/sortable";
import { useDroppable } from "@dnd-kit/core";
import styles from "./TabBar.module.css";

/**
 * @file The tab bar of one panel (app code with a CSS Module; Base UI Tabs does not cover closable,
 * draggable document tabs): 36px high, one tab per open page with its menu icon and label, the
 * active one on the paper surface with a bottom line in the primary colour while its panel has
 * focus, a close button (shown on hover and on the active tab), drag and drop by @dnd-kit with drop
 * markers, and a double click that maximises the panel. Closing a tab first runs its will-navigate
 * hooks, so unsaved work in it is asked for ("Save changes?", `UnsavedChangesProvider`).
 */

type Props = {
    panelId: string;
    panelHasFocus: boolean;
};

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
    const t = useT();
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
        <div
            ref={setNodeRef}
            className={styles.tab}
            data-active={isActive || undefined}
            data-panel-focus={panelHasFocus || undefined}
            data-tab-id={tab.id}
            data-dragging={isDragging || undefined}
            onClick={() => onActivate(tab.id)}
            onDoubleClick={onDoubleClick}
            {...attributes}
            {...listeners}
        >
            {icon && <Icon name={icon} size="md" className={styles.icon} />}
            <span className={styles.label}>{label}</span>
            {canClose && <IconButton
                className={styles.close}
                size="small"
                aria-label={t("Close")}
                onClick={(e) => onClose(e, tab.id)}
                onPointerDown={(e) => e.stopPropagation()}
            >
                <Icon name="close" size="sm" />
            </IconButton>}
        </div>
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
        // Unsaved work in the tab (its page, its record column) is asked for first ("Save changes?").
        runWillNavigateHooks(tabId, () => dispatch({ type: "TAB_CLOSE", tabId }));
    };

    const onTabActivate = (tabId: string) => {
        dispatch({ type: "TAB_ACTIVATE", tabId });
    };

    const onTabDoubleClick = () => {
        dispatch({ type: "PANEL_TOGGLE_MAXIMIZE", panelId });
    };

    return (
        <div ref={setDropRef} className={styles.bar} data-tabbar-panel={panelId}>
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
        </div>
    );
}
