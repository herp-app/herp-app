import type { IWorkflowMessageSignal } from "herp-types";
import { useCallback } from "react";
import type { Manager } from "socket.io-client";
import { useLatest } from "../app/useLatest";
import { useEventsSocket } from "../events/useEventsSocket";
import type { ISessionClient } from "../session/sessionClient";
import { parseWorkflowMessageEvent, WORKFLOW_MESSAGE_SOURCE } from "./messageSignal";

/**
 * @file React hook that subscribes `/events/workflowMessage` on the foreground events connection
 * (useEventsSocket) and hands each signal parsed by messageSignal to the caller as an in-app banner.
 */

/** Show-message signals as in-app banners (plan §5 "Messages"); closed while `manager` is undefined. */
export function useWorkflowMessages(
    manager: Manager | undefined,
    client: ISessionClient,
    onMessage: (signal: IWorkflowMessageSignal) => void,
): void {
    const onMessageRef = useLatest(onMessage);
    const onLog = useCallback((raw: unknown) => {
        const signal = parseWorkflowMessageEvent(raw);
        if (signal) onMessageRef.current(signal);
    }, [onMessageRef]);
    useEventsSocket(manager, client, WORKFLOW_MESSAGE_SOURCE, onLog);
}
