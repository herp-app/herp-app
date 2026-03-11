import SystemLogMessageError from "./SystemLogMessageError.js";
import type { SystemLogVariant } from "./SystemLogMessageError.js";

type AdministrationErrorOptions = {
    message: string;
    variant?: SystemLogVariant;
    readableOnUi?: boolean;
    details?: string;
    source?: string;
};

export default class AdministrationError extends SystemLogMessageError {
    constructor(options: AdministrationErrorOptions) {
        super({
            ...options,
            category: "administration",
        });
        this.name = "AdministrationError";
    }
}
