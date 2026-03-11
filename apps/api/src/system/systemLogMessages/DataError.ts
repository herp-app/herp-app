import SystemLogMessageError from "./SystemLogMessageError.js";
import type { SystemLogVariant } from "./SystemLogMessageError.js";

type DataErrorOptions = {
    message: string;
    variant?: SystemLogVariant;
    readableOnUi?: boolean;
    details?: string;
    source?: string;
};

export default class DataError extends SystemLogMessageError {
    constructor(options: DataErrorOptions) {
        super({
            ...options,
            category: "data",
        });
        this.name = "DataError";
    }
}
