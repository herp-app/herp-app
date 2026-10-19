import { io } from "socket.io-client";
import type { IJobSocket, JobSocketAuth } from "./jobWatcher";

/**
 * @file The socket factory behind the job watcher in useRun: one fresh websocket-only socket.io
 * connection per job, with socket.io's own reconnection off so jobWatcher owns the policy.
 */

/**
 * A fresh socket on `/workflowJob/<jobId>` for the job watcher. socket.io's own reconnection is
 * off: the watcher owns the reconnect limits (plan §5 "Connecting").
 */
export function connectJobSocket(origin: string, jobId: string, auth: JobSocketAuth): IJobSocket {
    const socket = io(`${origin}/workflowJob/${encodeURIComponent(jobId)}`, {
        transports: ["websocket"],
        reconnection: false,
        forceNew: true,
        auth,
    });
    return {
        on: (event, listener) => socket.on(event, listener),
        emit: (event, ...args) => socket.emit(event, ...args),
        disconnect: () => socket.disconnect(),
    };
}
