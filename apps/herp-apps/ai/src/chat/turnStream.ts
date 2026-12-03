import type { TurnEvent } from "./turnEvents.js";
import type { ITurn, ITurnStore } from "./turnStore.js";

/**
 * @file A turn's events as a server-sent event stream. It reads the same event log as the poll
 * route and writes one frame per event, with the event's `seq` as the frame's id. The first frame
 * is a comment and goes out at once, so the client knows the stream passes every proxy on the way.
 * While nothing happens a keepalive comment goes out. The last frame is `event: end` when the turn
 * is over, or `event: reconnect` after a while: the client then opens a new stream, which also
 * brings the turn a fresh user token. Both name the offset to go on from.
 */

/** The silence after which a keepalive comment goes out. */
export const KEEP_ALIVE_MS = 15_000;
/** How long one stream lasts before the client is asked to connect again. */
export const RECONNECT_MS = 45_000;

/** The headers of the stream: an event stream that no proxy may cache, change or hold back. */
export const STREAM_HEADERS = {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    "X-Accel-Buffering": "no",
} as const;

export const OPEN_FRAME = ": open\n\n";
export const KEEP_ALIVE_FRAME = ": keepalive\n\n";

/** One event as a frame. JSON has no line break, so the data is always one line. */
export const eventFrame = (event: TurnEvent): string => `id: ${event.seq}\ndata: ${JSON.stringify(event)}\n\n`;

/** The last frame of a stream: the turn is over (`end`), or the client connects again (`reconnect`). */
export const lastFrame = (kind: "end" | "reconnect", next: number): string => `event: ${kind}\ndata: ${JSON.stringify({ next })}\n\n`;

export interface ITurnStreamInput {
    store: ITurnStore;
    turn: ITurn;
    /** The number of events the client has read already. */
    after: number;
    write(frame: string): void;
    /** False once the client is gone. */
    isOpen(): boolean;
    keepAliveMs?: number;
    reconnectMs?: number;
}

/** Writes the turn's events from `after` on until the turn ends, the time is up or the client is gone. */
export async function streamTurn(input: ITurnStreamInput): Promise<void> {
    const { store, turn, write, isOpen } = input;
    const keepAliveMs = input.keepAliveMs ?? KEEP_ALIVE_MS;
    const endsAt = Date.now() + (input.reconnectMs ?? RECONNECT_MS);
    let offset = input.after;

    if (!isOpen()) return;
    write(OPEN_FRAME);
    for (;;) {
        const left = endsAt - Date.now();
        // With no time left the read does not wait: it only hands out what is there.
        const read = await store.read(turn, offset, Math.max(0, Math.min(keepAliveMs, left)));
        if (!isOpen()) return;
        for (const event of read.events) write(eventFrame(event));
        offset = read.next;
        if (read.done) return write(lastFrame("end", offset));
        if (left <= 0) return write(lastFrame("reconnect", offset));
        if (read.events.length === 0) write(KEEP_ALIVE_FRAME);
    }
}
