import { useEffect, useRef } from "react";
import { useActiveTab } from "./TabContext";
import { getTabAction, getTabContentId } from "./ITab";
import { useDataContextSet, useDataContextClear } from "../dataContext/DataContext";
import type { IMenuAction } from "herp-types";
import { getUntrackedObject } from "react-tracked";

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
        const contentId = getTabContentId(activeTab);

        const syncKey = `${action._hid}::${contentId ?? ""}`;
        if (syncKey === lastSyncRef.current) return;
        lastSyncRef.current = syncKey;

        const raw = getUntrackedObject(action) ?? action;
        setAction(structuredClone(raw));
        if (contentId) {
            setContentId({ contentId });
        } else {
            clearContentId();
        }
    }, [activeTab, setAction, setContentId, clearContentId]);

    return null;
}
