import type { IWorkflowNavigateSignal } from "herp-types";
import { useAtomValue } from "jotai";
import useSystemEvents from "../../utils/socket/useSystemEvents";
import useTabNavigate from "../../app/tabs/useTabNavigate";
import { userAtom } from "../user/UserContext";
import { menusAtom } from "../menus/MenuContext";

const TARGETS = ["sameTab", "newTab", "newPane"] as const;

function parseSignal(data: unknown): IWorkflowNavigateSignal | undefined {
    if (!data || typeof data !== "object") return undefined;
    const signal = data as IWorkflowNavigateSignal;
    if (typeof signal.user !== "string" || signal.user.length === 0) return undefined;
    if (!TARGETS.includes(signal.target)) return undefined;
    return signal;
}

/**
 * Bridges the workflow Navigate node into the tab system: `workflowNavigate`
 * events on the generic `/events` stream carry a target user + destination
 * (menu and/or contentId, hids only) — every open client of that user
 * navigates, everyone else ignores the signal. A menu the user cannot see
 * (missing permission) is a silent no-op; without a menu the content's
 * canonical route opens (`goToContent`). Renders nothing — mounted in the
 * app shell.
 */
export default function WorkflowNavigateSync() {
    const user = useAtomValue(userAtom);
    const allMenus = useAtomValue(menusAtom);
    const { goTarget, goToContent } = useTabNavigate();

    useSystemEvents(["workflowNavigate"], ["navigate"], (event) => {
        const signal = parseSignal(event.payload?.data);
        if (!signal || signal.user !== String(user._hid)) return;

        if (signal.menu) {
            const menu = allMenus.find((entry) => String(entry._hid) === signal.menu);
            if (!menu) return; // not in this user's menus — nothing to open
            goTarget(menu, signal.contentId ? { _hid: signal.contentId } : undefined, {
                target: signal.target,
                focus: signal.focus,
            });
            return;
        }
        if (signal.contentId) {
            goToContent(signal.contentId, { target: signal.target, focus: signal.focus });
        }
    });

    return null;
}
