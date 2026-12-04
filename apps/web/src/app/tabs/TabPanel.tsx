import { memo, useEffect, useRef, useState } from "react";
import { Box, styled } from "@mui/material";
import TabBar from "./TabBar";
import { useSetAtom } from "jotai";
import { tabAtom, useActiveTabForPanel, useTabsForPanel, TabIdProvider } from "./TabContext";
import { getTabAction, getTabContentId, getTabMenuHid, getTabContextContentId } from "./ITab";
import { DataContextProvider, useDataContextSet, useDataContext, useDataContextClear } from "../dataContext/DataContext";
import { resolveContextDetailed } from "../dataContext/useDataContextResolver";
import Routing from "../Routing";
import type { IMenuAction, ISchema, IValues } from "herp-types";
import generateTemporaryHid from "../../utils/generateTemporaryHid";
import { getLabel } from "../../utils/helper";
import type { ITab } from "./ITab";
import { SectionPortalProvider } from "../../ui/section/SectionPortalContext";
import { TabPanelRailProvider } from "../../ui/section/PageAreaTargetContext";
import { UnsavedChangesProvider } from "../unsaved/UnsavedChanges";
import { useAtomValue } from "jotai";
import { menusAtom } from "../../components/menus/MenuContext";
import { useT } from "../../components/translation/Translation";
import { tabLabelText } from "./tabLabel";

/**
 * @file One tab panel: its tab bar and the content of every open tab. Each tab
 * gets its own DataContext with the current action and contentId, and a label
 * resolved from its menu. The contentId is the record of the current entry. It is
 * not the record that a list and detail view shows beside its list. Inactive tabs
 * stay mounted but hidden, so their form state survives. The panel is also the
 * portal target of its sections. Each tab marks its content as tab-panel content,
 * so its page hosts give their rail page area a right sidebar, and has its own
 * "Save changes?" question for the unsaved forms in it (UnsavedChangesProvider).
 */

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
 * Bridge that syncs the current navStack entry's action/contentId into the tab's DataContext.
 */
function TabContentBridge({ tab }: { tab: ITab }) {
    const [, setAction] = useDataContextSet<IMenuAction>("action");
    const [, setContentId] = useDataContextSet<{ contentId: string }>("contentId");
    const clearContentId = useDataContextClear("contentId");
    const action = getTabAction(tab);
    const contentId = getTabContextContentId(tab);

    useEffect(() => {
        setAction(structuredClone(action));
        if (contentId) {
            setContentId({ contentId });
        } else {
            clearContentId();
        }
    }, [tab.id, action._hid, contentId, tab.navStack.length]);

    return null;
}

/**
 * Resolves the menu's tabLabel expression against the current DataContext
 * and updates the tab's label via TAB_SET_LABEL.
 */
function TabLabelResolver({ tab }: { tab: ITab }) {
    const dispatch = useSetAtom(tabAtom);
    const menus = useAtomValue(menusAtom);
    const contextData = useDataContext();
    const t = useT();
    const menuHid = getTabMenuHid(tab);
    const contentId = getTabContentId(tab) ?? "";

    // Lock the label after first successful resolve per nav entry.
    // Without this, a dynamic tabLabel (e.g. "{{formValues.name}}") would fire
    // TAB_SET_LABEL on every keystroke, cascading re-renders to all TabPanel subscribers.
    const lockedEntryRef = useRef<string>("");

    useEffect(() => {
        const menu = menus.find(m => m._hid === menuHid);
        if (!menu?.tabLabel) {
            const entryKey = `${menuHid}:${contentId}:${tab.navStack.length}`;

            // No tabLabel expression. When the menu has no static label either,
            // derive a title from the open record in context (contentValues, or
            // the edit form's formValues) so a record tab reads e.g.
            // "Order #1234" instead of the generic "Tab". Locked once resolved
            // per nav entry — like the expression path — so it doesn't re-fire
            // on every keystroke. NOT run through t(): the title is user data,
            // not a UI string, and must not leak into the untranslated file.
            if (!menu?.label) {
                if (lockedEntryRef.current === entryKey) return;
                const record = (contextData.data?.contentValues?.values
                    ?? contextData.data?.formValues?.values) as IValues | undefined;
                const contentLabel = record ? getLabel(record) : "";
                if (contentLabel) {
                    lockedEntryRef.current = entryKey;
                    if (contentLabel !== tab.label) {
                        dispatch({ type: "TAB_SET_LABEL", tabId: tab.id, label: contentLabel });
                    }
                }
                // Else the record is still loading — keep any existing label and
                // retry on the next contextData change (no clear → no "Tab" flash).
                return;
            }

            // Menu carries a static label (TabBar will use it) — drop any stale
            // derived label so menu.label / "Tab" applies.
            if (tab.label) {
                dispatch({ type: "TAB_SET_LABEL", tabId: tab.id, label: "" });
            }
            lockedEntryRef.current = "";
            return;
        }

        const entryKey = `${menuHid}:${contentId}:${tab.navStack.length}`;
        if (lockedEntryRef.current === entryKey) return;

        try {
            const result = resolveContextDetailed({ _hid: "", _label: menu.tabLabel }, contextData);
            const label = String(result.resolved._label ?? "");
            if (label) {
                // Only run a *static* tabLabel through t() — that's a UI string
                // meant for translation. A tabLabel containing an expression
                // (`{{…}}`) resolves to user data (e.g. "{{formValues.number}}"
                // → "Order 1234"); translation pills inside it are already
                // handled during resolveContextDetailed, so a second t() here
                // would only push the resolved data value into the untranslated
                // file. Detect expressions by the `{{` delimiter.
                // A single expression that fell back to its defaultValue is a UI string again.
                const nextLabel = tabLabelText(menu.tabLabel, label, result.usedFallback, t);
                // Freeze the label only for expressions that track continuously
                // changing form input (`{{formValues.…}}`), so typing in the form
                // doesn't rename the tab on every keystroke. Expressions over
                // stable sources (e.g. the managed entity) must stay
                // re-resolvable: when this first runs, the shared context can
                // still hold the *previous* record (it's cleared lazily by the
                // next section, not on navigation), and locking would pin that
                // stale value — e.g. a freshly opened "Manage Customers" stuck
                // on the prior "Manage Address". Not locking is safe because the
                // dispatch below is already guarded by `nextLabel !== tab.label`.
                if (!result.usedFallback && menu.tabLabel.includes("formValues")) {
                    lockedEntryRef.current = entryKey;
                }
                if (nextLabel !== tab.label) {
                    dispatch({ type: "TAB_SET_LABEL", tabId: tab.id, label: nextLabel });
                }
            }
        } catch {
            // Expression not resolvable yet — keep current label, retry on next contextData change
        }
    }, [tab.id, menuHid, contentId, tab.navStack.length, contextData]);

    return null;
}

/**
 * Renders a single tab's content with its own DataContextProvider.
 * Stays mounted when inactive (hidden via CSS) to preserve form state.
 */
function TabContent({ tab, isActive, portalContainer }: { tab: ITab; isActive: boolean; portalContainer: HTMLElement | null }) {
    const action = getTabAction(tab);
    const contentId = getTabContextContentId(tab);

    // Schema for the `contentId` context so the pill picker has a leaf to
    // insert. Without it, `eachFieldDeep` walks an empty object and the
    // parent TreeItem becomes a folder with no clickable children — clicking
    // it silently does nothing.
    //
    // `hid` (with `idType: 'Content'`) — `isDataCompatible` accepts a hid
    // source against a `reference` target when `idType === reference.type`,
    // so this leaf inserts cleanly into a contentId reference field. For
    // typed reference targets (e.g. `Content__bundle__entity`) the strict
    // comparator still rejects it. Relaxing that is still open.
    const contentIdSchema: ISchema = {
        contentId: {
            _hid: generateTemporaryHid('Field__hid'),
            type: 'field',
            fieldType: 'hid',
            idType: 'Content',
            bundle: '',
            name: 'contentId',
            label: 'Content ID',
        } as unknown as ISchema[string],
    };

    const initialData = {
        action: {
            values: structuredClone(action),
            schema: {},
        },
        ...(contentId ? {
            contentId: {
                values: { contentId, _hid: "" },
                schema: contentIdSchema,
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
                <TabPanelRailProvider>
                    <TabIdProvider tabId={tab.id}>
                        <UnsavedChangesProvider>
                        <DataContextProvider
                            contextName={`tab-${tab.id}`}
                            parent
                            initialData={initialData}
                        >
                            <TabContentBridge tab={tab} />
                            <TabLabelResolver tab={tab} />
                            <Routing />
                        </DataContextProvider>
                        </UnsavedChangesProvider>
                    </TabIdProvider>
                </TabPanelRailProvider>
            </SectionPortalProvider>
        </Box>
    );
}

export default memo(function TabPanel({ panelId, isActive }: Props) {
    const dispatch = useSetAtom(tabAtom);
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
            <TabBar panelId={panelId} panelHasFocus={isActive} />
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
});
