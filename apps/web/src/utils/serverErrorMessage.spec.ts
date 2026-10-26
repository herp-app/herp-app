import { describe, expect, it } from "vitest";
import { AxiosError, AxiosHeaders } from "axios";
import { serverErrorMessage } from "./serverErrorMessage";

/**
 * @file Unit tests of serverErrorMessage: the api's message translated, a ValidationError by its
 * errorText and path, a network error by its own message, and the fallback without any text.
 */

const DE: Record<string, string> = {
    "Workflow is blocked": "Workflow ist blockiert",
    "Value is required": "Wert ist erforderlich",
    "Network Error": "Netzwerkfehler",
    "An unknown error occurred": "Ein unbekannter Fehler ist aufgetreten",
};
const translate = (text: string): string => DE[text] ?? text;

function answered(status: number, data: Record<string, unknown> | string | null): AxiosError {
    const config = { headers: new AxiosHeaders() };
    return new AxiosError("Request failed with status code " + status, AxiosError.ERR_BAD_REQUEST, config, undefined, {
        status, statusText: "", headers: {}, config, data,
    });
}

describe("serverErrorMessage", () => {
    it("translates the answer's message", () => {
        expect(serverErrorMessage(answered(409, { message: "Workflow is blocked", category: "data", variant: "error", readableOnUi: true }), translate))
            .toBe("Workflow ist blockiert");
    });

    it("names a validation error by its errorText and field path, never by the message composed per path", () => {
        const error = answered(400, { message: "Value is required at a.b of Schema x", errorText: "Value is required", path: ["a", "b"], category: "validation" });
        expect(serverErrorMessage(error, translate)).toBe("Wert ist erforderlich [a.b]");
        // Without a path only the errorText; an errorText outside a validation answer is not used.
        expect(serverErrorMessage(answered(400, { errorText: "Value is required", category: "validation" }), translate)).toBe("Wert ist erforderlich");
        expect(serverErrorMessage(answered(409, { message: "Workflow is blocked", errorText: "Value is required", category: "data" }), translate)).toBe("Workflow ist blockiert");
    });

    it("falls back to the request error's own message, then to a generic text", () => {
        expect(serverErrorMessage(new AxiosError("Network Error", AxiosError.ERR_NETWORK), translate)).toBe("Netzwerkfehler");
        // A proxy's html page or an empty body carries no message of its own.
        expect(serverErrorMessage(answered(502, "<html>Bad Gateway</html>"), translate)).toBe("Request failed with status code 502");
        expect(serverErrorMessage(answered(500, null), translate)).toBe("Request failed with status code 500");
        expect(serverErrorMessage(undefined, translate)).toBe("Ein unbekannter Fehler ist aufgetreten");
    });
});
