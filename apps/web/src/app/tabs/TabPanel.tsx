import { memo, useEffect, useRef, useState } from "react";
import { Box, styled } from "@mui/material";
import TabBar from "./TabBar";
import { useSetAtom } from "jotai";
import { tabAtom, useActiveTabForPanel, useTabsForPanel, TabIdProvider } from "./TabContext";
import { getTabAction, getTabContentId, getTabMenuHid } from "./ITab";
import { DataContextProvider, useDataContextSet, useDataContext, useDataContextClear } from "../dataContext/DataContext";
import { resolveContextDetailed } from "../dataContext/useDataContextResolver";
import Routing from "../Routing";
import type { IMenuAction, ISchema, IValues } from "herp-types";
import generateTemporaryHid from "../../utils/generateTemporaryHid";
import { getLabel } from "../../utils/helper";
import type { ITab } from "./ITab";
import { SectionPortalProvider } from "../../ui/section/SectionPortalContext";
import { PanelRailTargetProvider } from "../../ui/section/PageAreaTargetContext";
import styles from "./TabPanel.module.css";
import { useAtomValue } from "jotai";
import { menusAtom } from "../../components/menus/MenuContext";
import { useT } from "../../components/translation/Translation";

/**
 * @file One tab panel of the split layout: its tab bar, the panel-scoped portal target for section
 * header actions, and a body of the tabs' content (every tab stays mounted, only the active one is
 * shown) next to the panel's rail target, into which the active tab's page shows its `rail` page
 * area. Each tab renders inside its own DataContext, synced with its navigation entry.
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
    minWidth: 0,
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
    const contentId = getTabContentId(tab);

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
                const isExpression = menu.tabLabel.includes("{{");
                const nextLabel = isExpression ? label : t(label);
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
 * Only the active tab gets the panel's header-actions portal and rail target.
 */
function TabContent({ tab, isActive, portalContainer, railTarget }: { tab: ITab; isActive: boolean; portalContainer: HTMLElement | null; railTarget: HTMLElement | null }) {
    const action = getTabAction(tab);
    const contentId = getTabContentId(tab);

    // Schema for the `contentId` context so the pill picker has a leaf to
    // insert. Without it, `eachFieldDeep` walks an empty object and the
    // parent TreeItem becomes a folder with no clickable children — clicking
    // it silently does nothing.
    //
    // `hid` (with `idType: 'Content'`) — `isDataCompatible` accepts a hid
    // source against a `reference` target when `idType === reference.type`,
    // so this leaf inserts cleanly into a contentId reference field. For
    // typed reference targets (e.g. `Content__bundle__entity`) the strict
    // comparator still rejects — relaxing that is part of the broader
    // reference-type-guard work (step #4).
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
                <PanelRailTargetProvider container={isActive ? railTarget : null}>
                    <TabIdProvider tabId={tab.id}>
                        <DataContextProvider
                            contextName={`tab-${tab.id}`}
                            parent
                            initialData={initialData}
                        >
                            <TabContentBridge tab={tab} />
                            <TabLabelResolver tab={tab} />
                            <Routing />
                        </DataContextProvider>
                    </TabIdProvider>
                </PanelRailTargetProvider>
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
    // The rail target of this panel; a callback ref, so the active tab gets it once it mounts.
    const [railTarget, setRailTarget] = useState<HTMLDivElement | null>(null);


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
            <div className={styles.body}>
                <PanelContent>
                    {tabs.map((tab) => (
                        <TabContent
                            key={tab.id}
                            tab={tab}
                            isActive={tab.id === activeTab?.id}
                            portalContainer={portalContainer}
                            railTarget={railTarget}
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
                {/* Panel-scoped target of the active page's rail page area; hidden while empty. */}
                <div ref={setRailTarget} className={styles.railTarget} />
            </div>
        </PanelContainer>
    );
});
