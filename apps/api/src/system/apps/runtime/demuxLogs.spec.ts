import { demuxLogs, logTimeToSeconds, normalizeLogTime } from "./demuxLogs.js";

/**
 * @file Spec of reading a container log as docker sends it without a TTY: frames with an 8-byte
 * header (stream, then the size), each line with its time in front. Times come out in one fixed
 * form so they compare as strings, and turn into seconds with a fraction for the next `since`.
 * What is no buffer gives no lines, and a log without frames (a TTY) is read as plain text.
 */

/** One docker frame: stream 1 is stdout, 2 is stderr. */
function frame(stream: number, text: string): Buffer {
    const payload = Buffer.from(text, "utf8");
    const header = Buffer.alloc(8);
    header.writeUInt8(stream, 0);
    header.writeUInt32BE(payload.length, 4);
    return Buffer.concat([header, payload]);
}

describe("demuxLogs", () => {
    it("reads stdout and stderr frames in order, with the time apart from the text", () => {
        const raw = Buffer.concat([
            frame(1, "2026-11-15T10:00:00.123456789Z started\n"),
            frame(2, "2026-11-15T10:00:01.000000001Z failed: no config\n"),
        ]);

        expect(demuxLogs(raw)).toEqual([
            { stream: "stdout", time: "2026-11-15T10:00:00.123456789Z", line: "started" },
            { stream: "stderr", time: "2026-11-15T10:00:01.000000001Z", line: "failed: no config" },
        ]);
    });

    it("splits a frame that holds more than one line", () => {
        const raw = frame(1, "2026-11-15T10:00:00.1Z one\n2026-11-15T10:00:00.2Z two\n");

        expect(demuxLogs(raw).map((entry) => entry.line)).toEqual(["one", "two"]);
    });

    it("keeps an empty line and the spaces inside a line", () => {
        const raw = Buffer.concat([
            frame(1, "2026-11-15T10:00:00.1Z \n"),
            frame(1, "2026-11-15T10:00:00.2Z   indented  text\n"),
        ]);

        expect(demuxLogs(raw).map((entry) => entry.line)).toEqual(["", "  indented  text"]);
    });

    it("keeps a line without a time, with an empty time", () => {
        expect(demuxLogs(frame(1, "no time here\n"))).toEqual([{ stream: "stdout", time: "", line: "no time here" }]);
    });

    it("reads what is there of a frame that was cut off", () => {
        const whole = frame(1, "2026-11-15T10:00:00.1Z complete line\n");
        const raw = Buffer.concat([frame(1, "2026-11-15T10:00:00Z first\n"), whole.subarray(0, whole.length - 6)]);

        expect(demuxLogs(raw).map((entry) => entry.line)).toEqual(["first", "complete"]);
    });

    it("reads a log without frames as plain stdout text", () => {
        const raw = Buffer.from("2026-11-15T10:00:00.5Z tty line\nsecond\n", "utf8");

        expect(demuxLogs(raw)).toEqual([
            { stream: "stdout", time: "2026-11-15T10:00:00.500000000Z", line: "tty line" },
            { stream: "stdout", time: "", line: "second" },
        ]);
    });

    it("gives no lines for what is no buffer", () => {
        expect(demuxLogs(undefined)).toEqual([]);
        expect(demuxLogs({ message: "parsed json" })).toEqual([]);
        expect(demuxLogs("text")).toEqual([]);
        expect(demuxLogs(Buffer.alloc(0))).toEqual([]);
    });
});

describe("normalizeLogTime", () => {
    it("writes every time in UTC with nine digits after the second", () => {
        expect(normalizeLogTime("2026-11-15T10:00:00Z")).toBe("2026-11-15T10:00:00.000000000Z");
        expect(normalizeLogTime("2026-11-15T10:00:00.12Z")).toBe("2026-11-15T10:00:00.120000000Z");
        expect(normalizeLogTime("2026-11-15T11:30:00.5+01:30")).toBe("2026-11-15T10:00:00.500000000Z");
    });

    // Docker cuts trailing zeros, which breaks a string compare without this.
    it("makes times compare as strings", () => {
        const earlier = normalizeLogTime("2026-11-15T10:00:00.1Z") ?? "";
        const later = normalizeLogTime("2026-11-15T10:00:00.12Z") ?? "";
        expect(earlier < later).toBe(true);
    });

    it("is undefined for what is no time", () => {
        expect(normalizeLogTime("hello")).toBeUndefined();
        expect(normalizeLogTime("2026-13-45T10:00:00Z")).toBeUndefined();
        expect(normalizeLogTime("")).toBeUndefined();
    });
});

describe("logTimeToSeconds", () => {
    it("turns a time into unix seconds with the microseconds as fraction", () => {
        expect(logTimeToSeconds("2026-11-15T10:00:00.123456789Z")).toBe(1794736800.123456);
        expect(logTimeToSeconds("2026-11-15T10:00:00Z")).toBe(1794736800);
    });

    // A since that is a little early is fine (the client drops lines it has), a late one loses lines.
    it("never rounds up", () => {
        expect(logTimeToSeconds("2026-11-15T10:00:00.999999999Z")).toBe(1794736800.999999);
    });

    it("is undefined for what is no time", () => {
        expect(logTimeToSeconds("yesterday")).toBeUndefined();
    });
});
