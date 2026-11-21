import { useEffect, useRef } from "react";
import { useActiveTab } from "./TabContext";
import { getTabAction, getTabContextContentId } from "./ITab";
import { useDataContextSet, useDataContextClear } from "../dataContext/DataContext";
import type { IMenuAction } from "herp-types";

/**
 * @file Mirrors the active tab's action and record into the root data context (not the record a
 * list + detail view shows beside its list — see getTabContextContentId).
 */

/**
 * Bridges the active tab's action/contentId into the root DataContext.
 * This keeps RouteActionMapper's URL sync working unchanged.
 * Renders null — side-effect only component.
 */
export default function TabDataContextBridge() {
    const activeTab = useActiveTab();
    const [, setAction] = useDataContextSet<IMenuAction>("action");
    const [, setContentId] = useDataContextSet<{ contentId: string }>("contentId");
    const clearContentId = useDataContextClear("contentId");
    const lastSyncRef = useRef<string>("");

    useEffect(() => {
        if (!activeTab) return;

        const action = getTabAction(activeTab);
        const contentId = getTabContextContentId(activeTab);

        const syncKey = `${action._hid}::${contentId ?? ""}`;
        if (syncKey === lastSyncRef.current) return;
        lastSyncRef.current = syncKey;

        setAction(structuredClone(action));
        if (contentId) {
            setContentId({ contentId });
        } else {
            clearContentId();
        }
    }, [activeTab, setAction, setContentId, clearContentId]);

    return null;
}
