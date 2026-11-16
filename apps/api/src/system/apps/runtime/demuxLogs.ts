import type { IAppLogLine } from "herp-types";

/**
 * @file Reading a container log as docker sends it. Without a TTY docker puts every write in a
 * frame with an 8-byte header: the first byte names the stream (1 stdout, 2 stderr), the last four
 * give the size of the text after it. With `timestamps` each line starts with its time and a space.
 *
 * All functions here are pure. Times come out in one fixed form (UTC, nine digits after the
 * second), because docker cuts trailing zeros and then two times do not compare as strings. A time
 * also turns into unix seconds with a fraction, which is what docker takes as `since`.
 */

const TIME_PATTERN = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/;

/** The size of a frame header. */
const HEADER_SIZE = 8;

/**
 * A time from docker in the fixed form `2026-11-15T10:00:00.123456789Z`, or undefined when the text
 * is no time.
 */
export function normalizeLogTime(raw: string): string | undefined {
    const match = TIME_PATTERN.exec(raw);
    if (!match) {
        return undefined;
    }
    const [, date, clock, fraction = "", offset] = match;
    const millis = Date.parse(`${date}T${clock}${offset}`);
    if (Number.isNaN(millis)) {
        return undefined;
    }
    // toISOString is always UTC. Only the whole seconds are taken from it, the fraction stays as sent.
    return `${new Date(millis).toISOString().slice(0, 19)}.${fraction.padEnd(9, "0")}Z`;
}

/**
 * Unix seconds of a docker time, with the microseconds as fraction. A number cannot hold the
 * nanoseconds next to the seconds, so the rest is cut, never rounded up. A `since` that is a little
 * too early only brings a line again, and the client drops the lines it already has.
 */
export function logTimeToSeconds(time: string): number | undefined {
    const normalized = normalizeLogTime(time);
    if (!normalized) {
        return undefined;
    }
    const seconds = Date.parse(`${normalized.slice(0, 19)}Z`) / 1000;
    // Built as text, so the number is the same as the one written in the source.
    return Number(`${seconds}.${normalized.slice(20, 26)}`);
}

/** One line of text, split into its time and the text after it. */
function parseLine(stream: IAppLogLine["stream"], text: string): IAppLogLine {
    const line = text.endsWith("\r") ? text.slice(0, -1) : text;
    const space = line.indexOf(" ");
    const head = space < 0 ? line : line.slice(0, space);
    const time = normalizeLogTime(head);
    if (!time) {
        return { stream, time: "", line };
    }
    return { stream, time, line: space < 0 ? "" : line.slice(space + 1) };
}

/** The lines of a piece of text. A line break at the end does not make an empty line after it. */
function linesOf(stream: IAppLogLine["stream"], text: string): Array<IAppLogLine> {
    if (text.length === 0) {
        return [];
    }
    const parts = text.split("\n");
    if (parts[parts.length - 1] === "") {
        parts.pop();
    }
    return parts.map((part) => parseLine(stream, part));
}

/** Whether a frame header starts at this offset: a stream byte 0, 1 or 2, then three zero bytes. */
function isFrameHeader(buffer: Buffer, offset: number): boolean {
    return buffer.length - offset >= HEADER_SIZE
        && buffer[offset] <= 2
        && buffer[offset + 1] === 0
        && buffer[offset + 2] === 0
        && buffer[offset + 3] === 0;
}

/**
 * The lines of a docker log answer. What is no buffer (docker-modem parses an answer that looks
 * like JSON) gives no lines. A log without frames, as a container with a TTY writes it, is read as
 * plain stdout text. A frame that was cut off is read as far as it goes.
 */
export function demuxLogs(raw: unknown): Array<IAppLogLine> {
    if (!Buffer.isBuffer(raw) || raw.length === 0) {
        return [];
    }
    if (!isFrameHeader(raw, 0)) {
        return linesOf("stdout", raw.toString("utf8"));
    }

    const lines: Array<IAppLogLine> = [];
    let offset = 0;
    while (offset < raw.length) {
        if (!isFrameHeader(raw, offset)) {
            // Something without a header after the frames: keep it as text, do not lose it.
            lines.push(...linesOf("stdout", raw.subarray(offset).toString("utf8")));
            break;
        }
        const stream = raw[offset] === 2 ? "stderr" : "stdout";
        const size = raw.readUInt32BE(offset + 4);
        const end = Math.min(offset + HEADER_SIZE + size, raw.length);
        lines.push(...linesOf(stream, raw.subarray(offset + HEADER_SIZE, end).toString("utf8")));
        offset = end;
    }
    return lines;
}
