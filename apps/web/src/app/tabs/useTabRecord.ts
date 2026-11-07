import { useCallback, useMemo, useRef } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { runWillNavigateHooks, tabAtom, useTabId } from "./TabContext";

/**
 * @file The record of the tab's current entry, read and set without navigating. A list + detail
 * view keeps the record it shows there: the URL names it (`<view path>/<hid>`), so a copied link or
 * a reload opens the same record again, and changing it is no step of the tab's back history.
 */

export interface ITabRecord {
    contentId?: string;
    /** Sets or clears the record; a form with unsaved changes in the tab is asked first. */
    setContentId: (contentId?: string) => void;
}

/** The current entry's record and its setter, or undefined outside a tab. */
export default function useTabRecord(): ITabRecord | undefined {
    const tabId = useTabId();
    const state = useAtomValue(tabAtom);
    const dispatch = useSetAtom(tabAtom);
    const tab = tabId ? state.tabs.find((candidate) => candidate.id === tabId) : undefined;
    const top = tab?.navStack[tab.navStack.length - 1];
    const menuHid = top?.menuHid;
    const contentId = top?.contentId;
    const panelId = tab?.panelId;

    // The setter keeps its identity while the entry stays the same.
    const current = useRef({ tabId, menuHid, contentId, panelId });
    current.current = { tabId, menuHid, contentId, panelId };
    const setContentId = useCallback((next?: string) => {
        const { tabId: id, menuHid: menu, contentId: shown, panelId: panel } = current.current;
        if (!id || !menu || shown === next) return;
        runWillNavigateHooks(id, () => {
            // The address bar follows the active panel: a record opened in the other split panel
            // makes that one active, as any navigation there does.
            if (panel) dispatch({ type: "PANEL_FOCUS", panelId: panel });
            dispatch({ type: "TAB_SET_CONTENT_ID", tabId: id, menuHid: menu, contentId: next });
        });
    }, [dispatch]);

    return useMemo(() => (tabId && menuHid ? { contentId, setContentId } : undefined), [tabId, menuHid, contentId, setContentId]);
}
