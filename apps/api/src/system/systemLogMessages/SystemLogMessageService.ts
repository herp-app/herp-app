import * as fs from "fs";
import * as path from "path";
import { randomUUID } from "crypto";
import SystemLogMessageError from "./SystemLogMessageError.js";
import type { SystemLogVariant, SystemLogErrorCategory } from "./SystemLogMessageError.js";

export type SystemLogSource = "server" | "client";

export interface ISystemLogMessage {
    id: string;
    message: string;
    category: SystemLogErrorCategory;
    variant: SystemLogVariant;
    readableOnUi: boolean;
    details?: string;
    source: SystemLogSource;
    timestamp: string;
}

type LogListener = (log: ISystemLogMessage) => void;

class SystemLogMessageService {
    private static instance: SystemLogMessageService;
    private _logDir: string;
    private _listeners: LogListener[] = [];
    /** Appends run one after another off the event loop; `flush` awaits the tail. */
    private _writeQueue: Promise<void> = Promise.resolve();

    public static getInstance(): SystemLogMessageService {
        if (!SystemLogMessageService.instance) {
            SystemLogMessageService.instance = new SystemLogMessageService();
        }
        return SystemLogMessageService.instance;
    }

    private constructor() {}

    public init(logDir: string) {
        this._logDir = path.resolve(logDir);
        if (!fs.existsSync(this._logDir)) {
            fs.mkdirSync(this._logDir, { recursive: true });
        }
    }

    public log(options: {
        message: string;
        variant: SystemLogVariant;
        source: SystemLogSource;
        category?: SystemLogErrorCategory;
        readableOnUi?: boolean;
        details?: string;
    }): ISystemLogMessage {
        const logEntry: ISystemLogMessage = {
            id: randomUUID(),
            message: options.message,
            category: options.category ?? "administration",
            variant: options.variant,
            readableOnUi: options.readableOnUi ?? true,
            details: options.details,
            source: options.source,
            timestamp: new Date().toISOString(),
        };

        this._writeToFile(logEntry);
        this._notifyListeners(logEntry);
        return logEntry;
    }

    public logFromError(error: SystemLogMessageError, source: SystemLogSource = "server"): ISystemLogMessage {
        return this.log({
            message: error.message,
            variant: error.variant,
            source,
            category: error.category,
            readableOnUi: error.readableOnUi,
            details: error.details ?? error.stack,
        });
    }

    public logFromUnknownError(error: unknown, source: SystemLogSource = "server"): ISystemLogMessage {
        const message = error instanceof Error ? error.message : String(error);
        const details = error instanceof Error ? error.stack : undefined;
        return this.log({
            message,
            variant: "error",
            source,
            category: "administration",
            readableOnUi: false,
            details,
        });
    }

    /** Resolves once every log line queued so far has reached its file. */
    public flush(): Promise<void> {
        return this._writeQueue;
    }

    public onLog(listener: LogListener) {
        this._listeners.push(listener);
    }

    public offLog(listener: LogListener) {
        const index = this._listeners.indexOf(listener);
        if (index >= 0) {
            this._listeners.splice(index, 1);
        }
    }

    public readLogs(source?: SystemLogSource, lines: number = 200): ISystemLogMessage[] {
        const fileName = this._getLogFileName(source);
        const filePath = path.join(this._logDir, fileName);

        if (!fs.existsSync(filePath)) {
            return [];
        }

        const content = fs.readFileSync(filePath, "utf-8");
        const logLines = content.trim().split("\n").filter(Boolean);
        const lastLines = logLines.slice(-lines);

        return lastLines.map(line => {
            try {
                return JSON.parse(line) as ISystemLogMessage;
            } catch {
                return null;
            }
        }).filter(Boolean) as ISystemLogMessage[];
    }

    private _writeToFile(logEntry: ISystemLogMessage) {
        if (!this._logDir) { return; }

        const fileName = this._getLogFileName(logEntry.source);
        const filePath = path.join(this._logDir, fileName);
        const line = JSON.stringify(logEntry) + "\n";

        // Asynchronous and serialised: the REST error handler logs every 400
        // and 403, and a synchronous append there blocked the event loop for
        // every other request on each of them. The chain keeps line order and
        // survives a failed write.
        this._writeQueue = this._writeQueue
            .then(() => fs.promises.appendFile(filePath, line, "utf-8"))
            .catch((e: unknown) => {
                console.error("Failed to write log to file:", e);
            });
    }

    private _getLogFileName(source?: SystemLogSource): string {
        const date = new Date().toISOString().split("T")[0];
        if (source === "client") {
            return `client-${date}.log`;
        }
        return `server-${date}.log`;
    }

    private _notifyListeners(logEntry: ISystemLogMessage) {
        for (const listener of this._listeners) {
            try {
                listener(logEntry);
            } catch {
                // prevent listener errors from breaking the logging
            }
        }
    }
}

export default SystemLogMessageService;
