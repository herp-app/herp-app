/**
 * @file The base error of the system log: it carries category, variant and whether the message may be shown on the UI.
 */

export type SystemLogVariant = "error" | "warning" | "info" | "success" | "log";

/** `secret` is the audit trail of the secret store: who set, cleared or revealed a secret, never the value. */
export type SystemLogErrorCategory = "validation" | "data" | "permission" | "administration" | "secret";

export interface SystemLogMessageErrorOptions {
    message: string;
    category: SystemLogErrorCategory;
    variant?: SystemLogVariant;
    readableOnUi?: boolean;
    details?: string;
    source?: string;
}

export default class SystemLogMessageError extends Error {
    private _category: SystemLogErrorCategory;
    private _variant: SystemLogVariant;
    private _readableOnUi: boolean;
    private _details: string | undefined;
    private _source: string | undefined;
    private _timestamp: Date;

    constructor(options: SystemLogMessageErrorOptions) {
        super(options.message);
        this.name = "SystemLogMessageError";
        this._category = options.category;
        this._variant = options.variant ?? "error";
        this._readableOnUi = options.readableOnUi ?? true;
        this._details = options.details;
        this._source = options.source;
        this._timestamp = new Date();

        // Capture stack trace
        if (Error.captureStackTrace) {
            Error.captureStackTrace(this, this.constructor);
        }
    }

    get category() { return this._category; }
    get variant() { return this._variant; }
    get readableOnUi() { return this._readableOnUi; }
    get details() { return this._details; }
    get source() { return this._source; }
    get timestamp() { return this._timestamp; }

    toJSON() {
        return {
            name: this.name,
            message: this.message,
            category: this._category,
            variant: this._variant,
            readableOnUi: this._readableOnUi,
            details: this._details,
            source: this._source,
            timestamp: this._timestamp.toISOString(),
        };
    }
}
