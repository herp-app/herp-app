/**
 * @file What the watcher tells an administrator: a mailbox that cannot be read
 * goes into herp's system log, once per cause — a server that stays down for a
 * day writes one line, not one per reconnect. A recovery clears the cause, so
 * the next failure is told again.
 */

/** The slice of herp-connect's REST client the log needs. */
export interface ISystemLogClient {
    post<T>(path: string, content: unknown): Promise<{ data: T }>;
}

export interface ISystemLog {
    /** Reports a failure of `subject` unless the same message was reported recently. */
    error(subject: string, message: string, details?: string): void;
    /** The subject works again: its next failure is reported. */
    resolved(subject: string): void;
}

/** The same failure is told again after this long. */
const REPEAT_AFTER = 6 * 60 * 60_000;

export function herpSystemLog(client: ISystemLogClient, now: () => number = Date.now): ISystemLog {
    const reported = new Map<string, { message: string; at: number }>();
    return {
        error(subject, message, details) {
            const last = reported.get(subject);
            if (last && last.message === message && now() - last.at < REPEAT_AFTER) return;
            const entry = { message, at: now() };
            reported.set(subject, entry);
            console.warn(`[email] ${message}`);
            client.post("/system-log-messages", {
                message,
                variant: "error",
                category: "administration",
                source: "server",
                timestamp: new Date(now()).toISOString(),
                ...(details ? { details } : {}),
            }).catch((error: unknown) => {
                // Not told (herp itself may be away): the next failure tries again.
                if (reported.get(subject) === entry) reported.delete(subject);
                console.warn(`[email] The system log refused an entry: ${error instanceof Error ? error.message : String(error)}`);
            });
        },
        resolved(subject) {
            reported.delete(subject);
        },
    };
}
