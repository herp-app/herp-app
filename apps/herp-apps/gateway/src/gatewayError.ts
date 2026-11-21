/**
 * @file The refusal the gateway answers with itself: a status and a message for the caller, sent
 * as `{ message }`. Errors of the core are mapped to one in the routes (routes.ts).
 */
export class GatewayError extends Error {
    constructor(public readonly status: number, message: string) {
        super(message);
        this.name = "GatewayError";
    }
}
