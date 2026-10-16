import type { IWorkflowMessageSignal } from "herp-types";
import { useAtomValue } from "jotai";
import useSystemEvents from "../../utils/socket/useSystemEvents";
import { useSystemLogMessage } from "../systemLogMessages/SystemLogMessagesContext";
import { userAtom } from "../user/UserContext";
import { randomUuid } from "herp-types/utils";

const LEVELS = ["info", "success", "warning", "error"] as const;

function parseSignal(data: unknown): IWorkflowMessageSignal | undefined {
    if (!data || typeof data !== "object") return undefined;
    const signal = data as IWorkflowMessageSignal;
    if (typeof signal.recipient !== "string" || signal.recipient.length === 0) return undefined;
    if (typeof signal.message !== "string" || signal.message.length === 0) return undefined;
    if (!LEVELS.includes(signal.level)) return undefined;
    return signal;
}

/**
 * Bridges the workflow Show-message node into the EXISTING system-log
 * snackbar: `workflowMessage` events on the generic `/events` stream carry a
 * recipient (user hid = exact match, role hid = membership) — matching
 * clients push the message into their LOCAL snackbar store (no server log
 * entry, no notification), everyone else ignores the signal. Renders
 * nothing — mounted in the app shell.
 */
export default function WorkflowMessageSync() {
    const user = useAtomValue(userAtom);
    const { addMessage } = useSystemLogMessage();

    useSystemEvents(["workflowMessage"], ["message"], (event) => {
        const signal = parseSignal(event.payload?.data);
        if (!signal) return;
        const mine = signal.recipient === String(user._hid)
            || (user.roles ?? []).some((role) => String(role) === signal.recipient);
        if (!mine) return;
        addMessage({
            id: randomUuid(),
            message: signal.message,
            ...(signal.title ? { title: signal.title } : {}),
            category: "administration",
            variant: signal.level,
            readableOnUi: true,
            source: "client",
            timestamp: new Date().toISOString(),
        });
    });

    return null;
}
