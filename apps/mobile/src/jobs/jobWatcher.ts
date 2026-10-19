import { applyPatch, type Operation } from "fast-json-patch";
import type { IWorkflowJobWire, IWorkflowTaskWire, WorkflowJobStatus } from "herp-types";

/**
 * @file Watches one workflow job over its live SharedDocument (`/workflowJob/<jobId>`, plan §5) and
 * reports what the shell has to do next: open the user's task, show the outcome, or stop
 * watching because the job continues in the background.
 *
 * Pure module: the socket factory, the token source, the task lister and the timers are injected.
 * The factory must create a fresh socket per call with socket.io's own reconnection switched
 * off (`reconnection: false`, `transports: ["websocket"]`) and the given `auth` callback — the
 * watcher owns the reconnect policy:
 *
 * - The namespace joins only once, right after the handshake, and only with a valid token. So
 *   `unauthenticated` before `document-init` means a new socket with a fresh token.
 * - No `document-init` within 8 s, a server disconnect or a connect error before the first init:
 *   one fresh reconnect at most, then `waiting`.
 * - Losing the socket after an init: at most 2 reconnects, then `waiting`.
 */

/** The socket.io-client surface the watcher uses. */
export interface IJobSocket {
    on(event: string, listener: (...args: unknown[]) => void): unknown;
    emit(event: string, ...args: unknown[]): unknown;
    disconnect(): unknown;
}

/** socket.io-client's `auth` callback form. */
export type JobSocketAuth = (callback: (data: { token: string }) => void) => void;

export interface IJobWatcherTimers {
    setTimeout(callback: () => void, ms: number): unknown;
    clearTimeout(handle: unknown): void;
}

export type FinishedStatus = Extract<WorkflowJobStatus, "done" | "failed" | "compensated" | "cancelled">;

export type WaitingReason =
    /** Suspended on a delay, callback or correlation. */
    | "suspended"
    /** Suspended on a user task none of the user's open tasks matches (e.g. another role's). */
    | "taskNotFound"
    /** Still pending/running/compensating after 20 s. */
    | "slow"
    /** The socket could not be (re)established within the caps. */
    | "disconnected"
    /** No token could be had. */
    | "offline"
    | "sessionEnded";

export type JobWatcherEvent =
    | { type: "task"; task: IWorkflowTaskWire }
    | { type: "finished"; status: FinishedStatus; error?: string }
    /** The watcher stopped; the job goes on without the phone watching. */
    | { type: "waiting"; reason: WaitingReason };

export interface IJobWatcherOptions {
    initTimeoutMs: number;
    slowRunMs: number;
    /** Delays of the task lookups after the first one. */
    taskRetryDelaysMs: number[];
    /** Reconnects allowed before the first `document-init`. */
    preInitReconnects: number;
    /** Reconnects allowed after an init. */
    postInitReconnects: number;
    /** Pause before a reconnect after an init. */
    reconnectDelayMs: number;
}

export const DEFAULT_JOB_WATCHER_OPTIONS: Readonly<IJobWatcherOptions> = Object.freeze({
    initTimeoutMs: 8_000,
    slowRunMs: 20_000,
    taskRetryDelaysMs: [300, 1_000],
    preInitReconnects: 1,
    postInitReconnects: 2,
    reconnectDelayMs: 1_000,
});

export interface IJobWatcherDeps {
    jobId: string;
    /** Creates a fresh socket for `/workflowJob/<jobId>` with this auth callback. */
    connect: (auth: JobSocketAuth) => IJobSocket;
    /**
     * An access token. With `stale`, a fresh one unless the held token already differs (the
     * session client's `refreshAccessToken`). Rejects with the session client's errors.
     */
    getToken: (options: { stale?: string }) => Promise<string>;
    /** Classifies a `getToken` rejection. */
    isSessionEnded: (error: unknown) => boolean;
    /** The user's open tasks (`GET /workflows/tasks?status=open`). */
    listOpenTasks: () => Promise<IWorkflowTaskWire[]>;
    onEvent: (event: JobWatcherEvent) => void;
    /** Tasks already shown, e.g. the one the user opened from Open tasks. */
    handledTaskHids?: Iterable<string>;
    timers?: IJobWatcherTimers;
    options?: Partial<IJobWatcherOptions>;
}

export interface IJobWatcher {
    start(): void;
    /** Stops for good without an event. */
    close(): void;
    /** App in the background: closes the socket, keeps the state. */
    suspend(): void;
    /** Foreground again: a fresh socket, the reconnect caps start over. */
    resume(): void;
    /** A task the shell showed by other means; it is never reported again. */
    markHandled(taskHid: string): void;
    isClosed(): boolean;
}

const FINISHED: ReadonlyArray<string> = ["done", "failed", "compensated", "cancelled"];
const RUNNING: ReadonlyArray<string> = ["pending", "running", "compensating"];

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** `{ version, document }` of `document-init` / `sync-2`. */
function parseSnapshot(value: unknown): { version: number; document: IWorkflowJobWire } | undefined {
    if (!isRecord(value) || typeof value.version !== "number" || !isRecord(value.document)) return undefined;
    return { version: value.version, document: value.document as unknown as IWorkflowJobWire };
}

/** An `IPatchServer`. */
function parsePatch(value: unknown): { fromVersion: number; toVersion: number; operations: Operation[] } | undefined {
    if (!isRecord(value) || typeof value.fromVersion !== "number" || typeof value.toVersion !== "number" || !Array.isArray(value.operations)) {
        return undefined;
    }
    return { fromVersion: value.fromVersion, toVersion: value.toVersion, operations: value.operations as Operation[] };
}

const defaultTimers: IJobWatcherTimers = {
    setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
    clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>),
};

export function createJobWatcher(deps: IJobWatcherDeps): IJobWatcher {
    const timers = deps.timers ?? defaultTimers;
    const options: IJobWatcherOptions = { ...DEFAULT_JOB_WATCHER_OPTIONS, ...deps.options };
    const handled = new Set<string>(deps.handledTaskHids ?? []);

    let closed = false;
    let suspended = false;
    let socket: IJobSocket | undefined;
    /** Identifies the current socket; events of older ones are ignored. */
    let attempt = 0;
    let attemptInitialized = false;
    let everInitialized = false;
    let handshakeToken: string | undefined;
    let forceFreshToken = false;
    let preInitReconnectsUsed = 0;
    let postInitReconnectsUsed = 0;
    let authRetriesUsed = 0;
    let initTimer: unknown;
    let slowTimer: unknown;
    let reconnectTimer: unknown;

    let document: IWorkflowJobWire | undefined;
    let version = -1;
    let resyncRequested = false;

    /** Bumped whenever the job enters a (new) suspension; a lookup belongs to one epoch. */
    let suspendEpoch = 0;
    let lastSuspendNode: string | undefined;
    let lookupEpoch: number | undefined;
    let lookupTimer: unknown;

    const clear = (handle: unknown) => {
        if (handle !== undefined) timers.clearTimeout(handle);
    };

    const dropSocket = () => {
        attempt += 1;
        clear(initTimer);
        initTimer = undefined;
        clear(reconnectTimer);
        reconnectTimer = undefined;
        const current = socket;
        socket = undefined;
        current?.disconnect();
    };

    const stopTimers = () => {
        clear(slowTimer);
        slowTimer = undefined;
        clear(lookupTimer);
        lookupTimer = undefined;
        lookupEpoch = undefined;
    };

    const close = () => {
        if (closed) return;
        closed = true;
        stopTimers();
        dropSocket();
    };

    const finish = (event: JobWatcherEvent) => {
        if (closed) return;
        close();
        deps.onEvent(event);
    };

    // ── Evaluation ────────────────────────────────────────────────

    const lookupTask = (epoch: number, nodeId: string, taskHid: string | undefined, round: number) => {
        lookupTimer = undefined;
        deps.listOpenTasks().then((tasks) => tasks, () => [] as IWorkflowTaskWire[]).then((tasks) => {
            if (closed || lookupEpoch !== epoch) return;
            const matching = tasks.filter((task) => task.jobId === deps.jobId && task.nodeId === nodeId && task.status === "open"
                && (taskHid === undefined || task._hid === taskHid));
            const fresh = matching.find((task) => !handled.has(task._hid));
            if (fresh) {
                lookupEpoch = undefined;
                handled.add(fresh._hid);
                deps.onEvent({ type: "task", task: fresh });
                return;
            }
            if (matching.length > 0) {
                // Already shown (opened from Open tasks, or before a reconnect): keep watching quietly.
                lookupEpoch = undefined;
                return;
            }
            const delay = options.taskRetryDelaysMs[round];
            if (delay === undefined) {
                finish({ type: "waiting", reason: "taskNotFound" });
                return;
            }
            lookupTimer = timers.setTimeout(() => lookupTask(epoch, nodeId, taskHid, round + 1), delay);
        });
    };

    const evaluate = () => {
        if (closed || suspended || !document) return;
        const status = document.status;

        if (FINISHED.includes(status)) {
            finish({ type: "finished", status: status as FinishedStatus, ...(document.error ? { error: document.error } : {}) });
            return;
        }

        if (RUNNING.includes(status)) {
            lastSuspendNode = undefined;
            clear(lookupTimer);
            lookupTimer = undefined;
            lookupEpoch = undefined;
            if (slowTimer === undefined) {
                slowTimer = timers.setTimeout(() => {
                    slowTimer = undefined;
                    finish({ type: "waiting", reason: "slow" });
                }, options.slowRunMs);
            }
            return;
        }

        clear(slowTimer);
        slowTimer = undefined;

        if (status !== "suspended") return;
        const waitState = document.waitState;
        if (!waitState || waitState.reason !== "userTask") {
            finish({ type: "waiting", reason: "suspended" });
            return;
        }
        if (lastSuspendNode !== waitState.nodeId) {
            lastSuspendNode = waitState.nodeId;
            suspendEpoch += 1;
            lookupEpoch = suspendEpoch;
            // Debug jobs carry the task hid in the wait state; milestone jobs match on job + node.
            const payloadTaskHid = isRecord(waitState.payload) && typeof waitState.payload.taskHid === "string"
                ? waitState.payload.taskHid
                : undefined;
            lookupTask(suspendEpoch, waitState.nodeId, payloadTaskHid, 0);
        }
    };

    // ── Document protocol ─────────────────────────────────────────

    const replaceDocument = (value: unknown) => {
        const snapshot = parseSnapshot(value);
        if (!snapshot) return;
        document = snapshot.document;
        version = snapshot.version;
        resyncRequested = false;
        evaluate();
    };

    const requestResync = (current: IJobSocket) => {
        if (resyncRequested) return;
        resyncRequested = true;
        // An empty hash never matches: the server answers with `sync-2`.
        current.emit("sync-1", "");
    };

    const applyServerPatch = (current: IJobSocket, value: unknown) => {
        const patch = parsePatch(value);
        if (!patch || !document) return;
        if (patch.toVersion <= version) return;
        if (patch.fromVersion !== version) {
            requestResync(current);
            return;
        }
        try {
            document = applyPatch(document, patch.operations, false, false).newDocument;
            version = patch.toVersion;
        } catch {
            requestResync(current);
            return;
        }
        evaluate();
    };

    // ── Connection ────────────────────────────────────────────────

    const reportTokenFailure = (error: unknown) => {
        finish({ type: "waiting", reason: deps.isSessionEnded(error) ? "sessionEnded" : "offline" });
    };

    /** A failure of the current socket before or after its init. */
    const connectionLost = () => {
        if (closed || suspended) return;
        dropSocket();
        if (everInitialized) {
            if (postInitReconnectsUsed >= options.postInitReconnects) {
                finish({ type: "waiting", reason: "disconnected" });
                return;
            }
            postInitReconnectsUsed += 1;
            reconnectTimer = timers.setTimeout(() => {
                reconnectTimer = undefined;
                openSocket();
            }, options.reconnectDelayMs);
            return;
        }
        if (preInitReconnectsUsed >= options.preInitReconnects) {
            finish({ type: "waiting", reason: "disconnected" });
            return;
        }
        preInitReconnectsUsed += 1;
        forceFreshToken = true;
        openSocket();
    };

    const openSocket = () => {
        if (closed || suspended) return;
        dropSocket();
        const myAttempt = attempt;
        attemptInitialized = false;
        const fresh = forceFreshToken;
        forceFreshToken = false;
        const isCurrent = () => !closed && !suspended && attempt === myAttempt;

        const auth: JobSocketAuth = (callback) => {
            deps.getToken(fresh ? { stale: handshakeToken } : {}).then((token) => {
                if (!isCurrent()) return;
                handshakeToken = token;
                callback({ token });
            }, (error: unknown) => {
                if (!isCurrent()) return;
                reportTokenFailure(error);
            });
        };

        const current = deps.connect(auth);
        socket = current;

        initTimer = timers.setTimeout(() => {
            initTimer = undefined;
            if (isCurrent() && !attemptInitialized) connectionLost();
        }, options.initTimeoutMs);

        current.on("document-init", (value) => {
            if (!isCurrent()) return;
            attemptInitialized = true;
            everInitialized = true;
            authRetriesUsed = 0;
            clear(initTimer);
            initTimer = undefined;
            replaceDocument(value);
        });
        current.on("sync-2", (value) => {
            if (isCurrent() && attemptInitialized) replaceDocument(value);
        });
        current.on("document-patch", (value) => {
            if (isCurrent() && attemptInitialized) applyServerPatch(current, value);
        });
        current.on("unauthenticated", () => {
            if (!isCurrent()) return;
            if (attemptInitialized) {
                // Joined already: keep the socket alive with a fresh token.
                deps.getToken({ stale: handshakeToken }).then((token) => {
                    if (!isCurrent()) return;
                    handshakeToken = token;
                    current.emit("update_token", token);
                }, (error: unknown) => {
                    if (isCurrent()) reportTokenFailure(error);
                });
                return;
            }
            // The join only happens at the handshake: a new socket with a fresh token.
            if (authRetriesUsed < 1) {
                authRetriesUsed += 1;
                forceFreshToken = true;
                openSocket();
                return;
            }
            connectionLost();
        });
        current.on("disconnect", (reason) => {
            if (!isCurrent()) return;
            // `io client disconnect` is our own close, which already moved on to a new attempt.
            if (reason === "io client disconnect") return;
            connectionLost();
        });
        current.on("connect_error", () => {
            if (isCurrent()) connectionLost();
        });
    };

    return {
        start() {
            if (closed || socket) return;
            openSocket();
        },
        close,
        suspend() {
            if (closed || suspended) return;
            suspended = true;
            stopTimers();
            dropSocket();
            // The lookup of the current suspension starts over once the job document is back.
            lastSuspendNode = undefined;
        },
        resume() {
            if (closed || !suspended) return;
            suspended = false;
            preInitReconnectsUsed = 0;
            postInitReconnectsUsed = 0;
            authRetriesUsed = 0;
            everInitialized = false;
            openSocket();
        },
        markHandled(taskHid) {
            handled.add(taskHid);
        },
        isClosed: () => closed,
    };
}
