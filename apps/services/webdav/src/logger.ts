import * as Fs from "node:fs";
import * as Path from "node:path";

export interface ILogger {
    info: (obj: unknown, msg?: string) => void;
    warn: (obj: unknown, msg?: string) => void;
    error: (obj: unknown, msg?: string) => void;
}

type Level = "info" | "warn" | "error";

/**
 * File + console logger for the WebDAV service. The wrapped HerpService
 * fastify instance runs with `logger: false`, so its `.log` is a no-op —
 * WebDAV needs a real trail because DAV clients swallow response bodies
 * (Finder only surfaces "-8058"), and the only way to see why a request
 * failed is server-side. Writes one JSON line per event to
 * `logs/webdav-<date>.log`, mirrored to the console.
 */
export default class FileLogger implements ILogger {
    private readonly _dir: string;
    private _day = "";
    private _stream?: Fs.WriteStream;

    constructor(dir: string) {
        this._dir = dir;
        Fs.mkdirSync(dir, { recursive: true });
    }

    public info(obj: unknown, msg?: string): void {
        this._write("info", obj, msg);
    }

    public warn(obj: unknown, msg?: string): void {
        this._write("warn", obj, msg);
    }

    public error(obj: unknown, msg?: string): void {
        this._write("error", obj, msg);
    }

    private _streamFor(day: string): Fs.WriteStream {
        if (this._stream && this._day === day) return this._stream;
        this._stream?.end();
        this._day = day;
        this._stream = Fs.createWriteStream(Path.join(this._dir, `webdav-${day}.log`), { flags: "a" });
        return this._stream;
    }

    private _write(level: Level, obj: unknown, msg?: string): void {
        const timestamp = new Date().toISOString();
        const fields = obj && typeof obj === "object" ? this._serialize(obj as Record<string, unknown>) : { value: obj };
        const entry = { level, timestamp, msg, ...fields };
        const line = JSON.stringify(entry);

        this._streamFor(timestamp.slice(0, 10)).write(line + "\n");
        const consoleLine = `[webdav ${level}] ${msg ?? ""} ${line}`;
        if (level === "error") console.error(consoleLine);
        else if (level === "warn") console.warn(consoleLine);
        else console.log(consoleLine);
    }

    /** Errors don't JSON-stringify their message/stack — unwrap them. */
    private _serialize(obj: Record<string, unknown>): Record<string, unknown> {
        const out: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(obj)) {
            out[key] = value instanceof Error ? { message: value.message, stack: value.stack } : value;
        }
        return out;
    }
}
