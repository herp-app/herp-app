import SystemLogMessageError from "./SystemLogMessageError.js";

type NotFoundErrorOptions = {
    message: string;
    readableOnUi?: boolean;
    details?: string;
    source?: string;
};

/**
 * A requested document/record does not exist — a normal client condition (e.g.
 * a dangling reference to a deleted record), not a server fault. The REST error
 * handler maps it to HTTP 404 and does NOT log it as a server error, so dangling
 * references don't spam the log.
 */
export default class NotFoundError extends SystemLogMessageError {
    constructor(options: NotFoundErrorOptions) {
        super({
            ...options,
            category: "data",
            variant: "warning",
        });
        this.name = "NotFoundError";
    }
}
