import type { TurnEvent, TurnState } from "../../chat/turnEvents.js";
import type { IHistoryMessage } from "../../chat/turnInput.js";
import { createSseParser } from "./sseParser.js";

/**
 * @file The palette panel's client for the app's turn routes. It starts a turn
 * with the question and the earlier messages the browser holds, stops a turn, and reads a turn's
 * events by offset until the turn is done. It knows no conversation: the caller keeps it. It reads
 * over one of two transports with the same contract: a server-sent event stream, when the host has
 * a fetch for it, or polling. The stream comes first; when it does not work the client goes on by
 * polling at the offset it reached, and when no first byte came in time (something on the way holds
 * the stream back) it remembers that for the browser session. Every poll and every new stream also
 * hands the turn a fresh user token, so reading must go on while a turn runs. A turn that is gone
 * (the app restarted, or the turn ended more than a minute ago) is told apart from a lost
 * connection; for up to an hour the app still says how such a turn ended, and the client hands that
 * on. It knows nothing of React and takes the api as a value, so a spec can drive it.
 */

/** The request options the client uses (a slice of axios' request config). */
export interface IChatRequest {
    params?: Record<string, number>;
    headers?: Record<string, string>;
    signal?: AbortSignal;
}

/** The slice of the app api the client needs (an axios instance fits it). */
export interface IChatApi {
    get<T>(url: string, config?: IChatRequest): Promise<{ data: T }>;
    post<T>(url: string, data?: unknown, config?: IChatRequest): Promise<{ data: T }>;
}

/** Why a turn did not start. `reason` is the app's: `limit` (three answers run) or `size` (too many characters). */
export interface IStartRefusal {
    refused: true;
    status: number | undefined;
    reason: string | undefined;
    message: string | undefined;
}

/** How reading a turn ended: it is done, it no longer exists, the reader was stopped, or the app cannot be reached. */
export type ReadEnd = "done" | "gone" | "aborted" | "lost";

/** What the app still knows of a turn that is gone. */
export interface IEndedTurn {
    state: TurnState;
}

export interface IReadOptions {
    /** The number of events already read. */
    after?: number;
    /** Gets every batch of new events, and the offset to read from next. */
    onEvents(events: TurnEvent[], next: number): void;
    /** Called before the read ends as `gone`, when the app still knows how the turn ended. */
    onEnded?(ended: IEndedTurn): void;
    signal?: AbortSignal;
}

export interface ITurnClient {
    /** Starts a turn with the question and the earlier messages, oldest first. */
    start(question: string, history: IHistoryMessage[]): Promise<{ turnId: string } | IStartRefusal>;
    stop(turnId: string): Promise<void>;
    read(turnId: string, options: IReadOptions): Promise<ReadEnd>;
}

/** What the client sends with a stream request. */
export interface IStreamRequest {
    headers: Record<string, string>;
    signal: AbortSignal;
}

/** The slice of a fetch `Response` the client reads a stream from. */
export interface IStreamAnswer {
    status: number;
    headers: { get(name: string): string | null };
    body: { getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }> } } | null;
    /** The answer as JSON, for an answer that is no stream. */
    json?(): Promise<unknown>;
}

/** Where the client remembers that this browser session polls (`sessionStorage` fits it). */
export interface ITransportMemory {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}

/** The key under which the client remembers the transport; the only value is "poll". */
export const TRANSPORT_KEY = "herp.ai.chat.transport";

export interface ITurnClientOptions {
    /** The tenant the turn runs in; without it the core's proxy names the user's own. */
    tenant?: string;
    sleep?: (ms: number) => Promise<void>;
    /**
     * A fetch against the app's api that hands out the answer while it is written (`appFetch` of
     * the host). Without it, on a host that has none, the client polls.
     */
    stream?: (path: string, init: IStreamRequest) => Promise<IStreamAnswer>;
    storage?: ITransportMemory;
    /** How long the client waits for the first byte of a stream before it polls instead. */
    firstByteMs?: number;
    /** The silence on an open stream after which the client polls instead. */
    idleMs?: number;
}

/** The seconds the app holds a poll that has nothing to tell yet. */
const WAIT_SECONDS = 20;
/** The failed polls in a row after which the connection counts as lost. */
const MAX_FAILURES = 6;
const FIRST_RETRY_MS = 1000;
const MAX_RETRY_MS = 5000;
/** How long the first byte of a stream may take. */
const FIRST_BYTE_MS = 4000;
/** The longest silence on an open stream; the app sends a keepalive every 15 seconds. */
const IDLE_MS = 25_000;

/** How reading a stream ended: with the turn's end, or with the offset to go on from by polling. */
type StreamEnd = { end: ReadEnd } | { pollFrom: number };

interface IReadAnswer {
    events: TurnEvent[];
    next: number;
    done: boolean;
}

/** The HTTP status of a refused request, or nothing when no answer came. */
function statusOf(error: unknown): number | undefined {
    const status = (error as { response?: { status?: unknown } } | null | undefined)?.response?.status;
    return typeof status === "number" ? status : undefined;
}

/** A string field of a refused request's answer. */
function answerText(error: unknown, key: "message" | "reason"): string | undefined {
    const data = (error as { response?: { data?: unknown } } | null | undefined)?.response?.data;
    const value = data && typeof data === "object" ? (data as Record<string, unknown>)[key] : undefined;
    return typeof value === "string" && value !== "" ? value : undefined;
}

function isReadAnswer(data: unknown): data is IReadAnswer {
    const answer = data as Partial<IReadAnswer> | null | undefined;
    return !!answer && typeof answer === "object" && Array.isArray(answer.events) && typeof answer.next === "number" && typeof answer.done === "boolean";
}

function isTurnEvent(value: unknown): value is TurnEvent {
    const event = value as { seq?: unknown; type?: unknown } | null | undefined;
    return !!event && typeof event === "object" && typeof event.seq === "number" && typeof event.type === "string";
}

/** The offset a last frame (`end` or `reconnect`) names, or nothing. */
function nextOf(data: string): number | undefined {
    const next = (JSON.parse(data) as { next?: unknown } | null | undefined)?.next;
    return typeof next === "number" ? next : undefined;
}

const TURN_STATES: ReadonlyArray<string> = ["done", "stopped", "error"];

/** What the answer to a request for a gone turn says of its end, or nothing. */
function endedOf(data: unknown): IEndedTurn | undefined {
    if (!data || typeof data !== "object") return undefined;
    const { reason, state } = data as Record<string, unknown>;
    if (reason !== "ended" || typeof state !== "string" || !TURN_STATES.includes(state)) return undefined;
    return { state: state as TurnState };
}

/** Whether another try can help: no answer at all, or the server's side failed. */
function isPassing(status: number | undefined): boolean {
    return status === undefined || status >= 500 || status === 408 || status === 429;
}

/**
 * The stream function for the client, from the `herp-widget` namespace of the host. A host before
 * widget API 1.6.0 has no `appFetch`: the answer is nothing, and the client polls.
 */
export function hostStream(host: { appFetch?: unknown }, appName: string): ITurnClientOptions["stream"] {
    const { appFetch } = host;
    if (typeof appFetch !== "function") return undefined;
    return (path, init) => (appFetch as (appName: string, path: string, init: IStreamRequest) => Promise<IStreamAnswer>)(appName, path, init);
}

export function createTurnClient(api: IChatApi, options: ITurnClientOptions = {}): ITurnClient {
    const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    const request = (extra: IChatRequest = {}): IChatRequest => ({
        ...extra,
        ...(options.tenant ? { headers: { "x-tenant": options.tenant } } : {}),
    });

    const firstByteMs = options.firstByteMs ?? FIRST_BYTE_MS;
    const idleMs = options.idleMs ?? IDLE_MS;
    /** Set once a stream gave no first byte; it also holds when the storage cannot be used. */
    let pollOnly = false;

    const mayStream = (): boolean => {
        if (!options.stream || pollOnly) return false;
        try {
            return options.storage?.getItem(TRANSPORT_KEY) !== "poll";
        } catch {
            return true;
        }
    };
    const rememberPoll = () => {
        pollOnly = true;
        try {
            options.storage?.setItem(TRANSPORT_KEY, "poll");
        } catch {
            // A blocked storage: the flag above holds for this widget.
        }
    };

    /** Reads the turn from the stream, one connection after the other, until it ends or fails. */
    async function readStream(stream: NonNullable<ITurnClientOptions["stream"]>, turnId: string, after: number, { onEvents, onEnded, signal }: IReadOptions): Promise<StreamEnd> {
        let offset = after;
        for (;;) {
            if (signal?.aborted) return { end: "aborted" };
            const connection = new AbortController();
            const abort = () => connection.abort();
            signal?.addEventListener("abort", abort);
            let waitingFor: "first" | "next" = "first";
            let timedOut = false;
            let timer: ReturnType<typeof setTimeout> | undefined;
            const arm = (ms: number) => {
                clearTimeout(timer);
                timer = setTimeout(() => {
                    timedOut = true;
                    connection.abort();
                }, ms);
            };
            try {
                arm(firstByteMs);
                const answer = await stream(`/turns/${turnId}/stream?after=${offset}`, {
                    headers: { Accept: "text/event-stream", ...(options.tenant ? { "x-tenant": options.tenant } : {}) },
                    signal: connection.signal,
                });
                if (answer.status === 404) {
                    const ended = endedOf(await answer.json?.().catch(() => undefined));
                    if (ended) onEnded?.(ended);
                    return { end: "gone" };
                }
                if (answer.status !== 200 || !answer.body || !(answer.headers.get("content-type") ?? "").startsWith("text/event-stream")) {
                    return { pollFrom: offset };
                }
                const reader = answer.body.getReader();
                const parser = createSseParser();
                let last: string | undefined;
                while (last === undefined) {
                    const { done, value } = await reader.read();
                    if (done || !value) break;
                    waitingFor = "next";
                    arm(idleMs);
                    const events: TurnEvent[] = [];
                    for (const frame of parser.push(value)) {
                        if (frame.event === "message") {
                            const event: unknown = JSON.parse(frame.data);
                            if (!isTurnEvent(event)) throw new Error("The app's stream cannot be read.");
                            events.push(event);
                            offset = Math.max(offset, event.seq + 1);
                        } else if (frame.event === "end" || frame.event === "reconnect") {
                            last = frame.event;
                            offset = Math.max(offset, nextOf(frame.data) ?? offset);
                            break;
                        }
                    }
                    if (events.length > 0) onEvents(events, offset);
                }
                if (last === "end") return { end: "done" };
                // A stream that closed without its last frame broke on the way.
                if (last !== "reconnect") return { pollFrom: offset };
            } catch {
                if (signal?.aborted) return { end: "aborted" };
                // No first byte: something on the way holds the stream back, and will do so again.
                if (timedOut && waitingFor === "first") rememberPoll();
                return { pollFrom: offset };
            } finally {
                clearTimeout(timer);
                signal?.removeEventListener("abort", abort);
                // Also closes a connection that is still open after its last frame.
                connection.abort();
            }
        }
    }

    return {
        async start(question, history) {
            try {
                const turnId = (await api.post<{ turnId?: unknown }>("/turns", { question, history }, request())).data?.turnId;
                if (typeof turnId === "string" && turnId !== "") return { turnId };
                return { refused: true, status: undefined, reason: undefined, message: undefined };
            } catch (error) {
                return { refused: true, status: statusOf(error), reason: answerText(error, "reason"), message: answerText(error, "message") };
            }
        },

        async stop(turnId) {
            await api.post(`/turns/${turnId}/stop`, {}, request());
        },

        async read(turnId, { after = 0, onEvents, onEnded, signal }) {
            let offset = after;
            let failures = 0;
            if (options.stream && mayStream()) {
                const streamed = await readStream(options.stream, turnId, offset, { onEvents, onEnded, signal });
                if ("end" in streamed) return streamed.end;
                offset = streamed.pollFrom;
            }
            for (;;) {
                if (signal?.aborted) return "aborted";
                try {
                    const { data } = await api.get<unknown>(`/turns/${turnId}`, request({ params: { after: offset, wait: WAIT_SECONDS }, ...(signal ? { signal } : {}) }));
                    if (!isReadAnswer(data)) throw new Error("The app's answer cannot be read.");
                    failures = 0;
                    if (data.events.length > 0) onEvents(data.events, data.next);
                    offset = Math.max(offset, data.next);
                    if (data.done) return "done";
                } catch (error) {
                    if (signal?.aborted) return "aborted";
                    const status = statusOf(error);
                    if (status === 404) {
                        const ended = endedOf((error as { response?: { data?: unknown } } | null | undefined)?.response?.data);
                        if (ended) onEnded?.(ended);
                        return "gone";
                    }
                    if (!isPassing(status)) return "lost";
                    failures += 1;
                    if (failures >= MAX_FAILURES) return "lost";
                    await sleep(Math.min(FIRST_RETRY_MS * 2 ** (failures - 1), MAX_RETRY_MS));
                }
            }
        },
    };
}
