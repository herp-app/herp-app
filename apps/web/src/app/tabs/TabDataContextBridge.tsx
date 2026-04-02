import { useEffect, useRef } from "react";
import { useActiveTab } from "./TabContext";
import { useDataContextSet } from "../dataContext/DataContext";
import type { IMenuAction } from "herp-types";

/**
 * Bridges the active tab's action/contentId into the root DataContext.
 * This keeps RouteActionMapper's URL sync working unchanged.
 * Renders null — side-effect only component.
 */
export default function TabDataContextBridge() {
    const activeTab = useActiveTab();
    const [, setAction] = useDataContextSet<IMenuAction>("action");
    const [, setContentId] = useDataContextSet<{ contentId: string }>("contentId");
    const lastSyncRef = useRef<string>("");

    useEffect(() => {
        if (!activeTab) return;

        // Build a sync key to avoid redundant dispatches
        const syncKey = `${activeTab.action._hid}::${activeTab.contentId ?? ""}`;
        if (syncKey === lastSyncRef.current) return;
        lastSyncRef.current = syncKey;

        setAction(activeTab.action);
        if (activeTab.contentId) {
            setContentId({ contentId: activeTab.contentId });
        }
    }, [activeTab, setAction, setContentId]);

    return null;
}
