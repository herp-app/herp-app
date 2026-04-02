import { useEffect, useRef, useState } from "react";
import { Box, styled } from "@mui/material";
import TabBar from "./TabBar";
import { useActiveTabForPanel, useTabsForPanel, useTabDispatch } from "./TabContext";
import { DataContextProvider, useDataContextSet, useDataContext } from "../dataContext/DataContext";
import { resolveContext } from "../dataContext/useDataContextResolver";
import Routing from "../Routing";
import type { IMenuAction } from "herp-types";
import type { ITab } from "./ITab";
import { SectionPortalProvider } from "../../ui/section/SectionPortalContext";
import { getUntrackedObject } from "react-tracked";
import { useMenuState } from "../../components/menus/MenuContext";
import { useT } from "../../components/translation/Translation";

type Props = {
    panelId: string;
    isActive: boolean;
};

const PanelContainer = styled(Box)({
    display: "flex",
    flexDirection: "column",
    width: "100%",
    height: "100%",
    overflow: "hidden",
});

const PanelContent = styled(Box)({
    flex: 1,
    overflow: "hidden",
    position: "relative",
});

/**
 * Bridge that syncs a tab's action/contentId into its local DataContext.
 */
function TabContentBridge({ tab }: { tab: ITab }) {
    const [, setAction] = useDataContextSet<IMenuAction>("action");
    const [, setContentId] = useDataContextSet<{ contentId: string }>("contentId");

    useEffect(() => {
        const action = getUntrackedObject(tab.action) ?? tab.action;
        setAction(structuredClone(action));
        if (tab.contentId) {
            setContentId({ contentId: tab.contentId });
        }
    }, [tab.id, tab.action._hid, tab.contentId]);

    return null;
}

/**
 * Resolves the menu's tabLabel expression against the current DataContext
 * and updates the tab's label via TAB_SET_LABEL.
 */
function TabLabelResolver({ tab }: { tab: ITab }) {
    const dispatch = useTabDispatch();
    const { menus } = useMenuState();
    const contextData = useDataContext();
    const t = useT();

    useEffect(() => {
        const menu = menus.find(m => m._hid === tab.menuHid);
        if (!menu?.tabLabel) {
            if (tab.label) {
                dispatch({ type: "TAB_SET_LABEL", tabId: tab.id, label: "" });
            }
            return;
        }

        try {
            const resolved = resolveContext({ _hid: "", _label: menu.tabLabel }, contextData);
            const label = String(resolved._label ?? "");
            if (label && label !== tab.label) {
                dispatch({ type: "TAB_SET_LABEL", tabId: tab.id, label: t(label) });
            }
        } catch {
            // Expression not resolvable yet — keep current label
        }
    }, [tab.id, tab.menuHid, contextData]);

    return null;
}

/**
 * Renders a single tab's content with its own DataContextProvider.
 * Stays mounted when inactive (hidden via CSS) to preserve form state.
 */
function TabContent({ tab, isActive, portalContainer }: { tab: ITab; isActive: boolean; portalContainer: HTMLElement | null }) {
    const initialData = {
        action: {
            values: structuredClone(getUntrackedObject(tab.action) ?? tab.action),
            schema: {},
        },
        ...(tab.contentId ? {
            contentId: {
                values: { contentId: tab.contentId, _hid: "" },
                schema: {},
            },
        } : {}),
    };

    return (
        <Box
            sx={{
                position: "absolute",
                inset: 0,
                overflow: "auto",
                display: isActive ? "block" : "none",
            }}
        >
            <SectionPortalProvider container={isActive ? portalContainer : null}>
                <DataContextProvider
                    contextName={`tab-${tab.id}`}
                    parent
                    initialData={initialData}
                >
                    <TabContentBridge tab={tab} />
                    <TabLabelResolver tab={tab} />
                    <Routing />
                </DataContextProvider>
            </SectionPortalProvider>
        </Box>
    );
}

export default function TabPanel({ panelId, isActive }: Props) {
    const dispatch = useTabDispatch();
    const tabs = useTabsForPanel(panelId);
    const activeTab = useActiveTabForPanel(panelId);
    const portalRef = useRef<HTMLDivElement>(null);
    const [portalContainer, setPortalContainer] = useState<HTMLElement | null>(null);

    useEffect(() => {
        setPortalContainer(portalRef.current);
    }, []);

    const onFocus = () => {
        if (!isActive) {
            dispatch({ type: "PANEL_FOCUS", panelId });
        }
    };

    return (
        <PanelContainer onClick={onFocus}>
            <TabBar panelId={panelId} />
            {/* Panel-scoped portal target for section header actions */}
            <div ref={portalRef} />
            <PanelContent>
                {tabs.map((tab) => (
                    <TabContent
                        key={tab.id}
                        tab={tab}
                        isActive={tab.id === activeTab?.id}
                        portalContainer={portalContainer}
                    />
                ))}
                {tabs.length === 0 && (
                    <Box
                        sx={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            height: "100%",
                            color: "text.secondary",
                        }}
                    />
                )}
            </PanelContent>
        </PanelContainer>
    );
}
