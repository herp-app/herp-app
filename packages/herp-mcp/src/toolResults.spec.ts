import { describe, expect, it } from "@jest/globals";
import { errorResult, textResult } from "./toolResults.js";

/**
 * @file Specs of the tool results: data as JSON text, and a failed run as a tool error that holds
 * the core's own reason and never the key, the signature or the config of the failed call.
 */

/** Fails like axios: its config holds the key and signature of the call, so it must never be passed on. */
function coreFailure(status: unknown, data?: unknown) {
    return Object.assign(new Error(`Request failed with status code ${String(status)}`), {
        config: { headers: { "x-herp-api-key": "made-up-key", "x-herp-signature": "made-up-signature" } },
        response: { status, data },
    });
}

describe("textResult", () => {
    it("answers the data as indented JSON text, with no error mark", () => {
        expect(textResult({ _hid: "Content__crm__customers.1", list: [1] })).toEqual({
            content: [{ type: "text", text: '{\n  "_hid": "Content__crm__customers.1",\n  "list": [\n    1\n  ]\n}' }],
        });
    });
});

describe("errorResult", () => {
    const textOf = (error: unknown) => {
        const result = errorResult(error);
        expect(result.isError).toBe(true);
        expect(result.content).toHaveLength(1);
        return result.content[0].text;
    };

    it("gives the message of an error without a response", () => {
        expect(textOf(new Error("Set at least one field."))).toBe("Error: Set at least one field.");
    });

    it("gives another thrown value as text", () => {
        expect(textOf("plain text")).toBe("Error: plain text");
        expect(textOf(undefined)).toBe("Error: undefined");
    });

    it("gives the status and the message of the core's answer", () => {
        expect(textOf(coreFailure(400, { message: "Value is required for field [state] in schema invoices" })))
            .toBe("Error: herp answered HTTP 400: Value is required for field [state] in schema invoices");
    });

    it("adds the error text, the path and the reason a message does not hold", () => {
        expect(textOf(coreFailure(400, { message: "Invalid value", errorText: "Must be a number", path: ["positions", 0, "qty"], reason: "validation" })))
            .toBe("Error: herp answered HTTP 400: Invalid value — Must be a number (path: positions.0.qty; reason: validation)");
    });

    it("leaves out what the message already holds", () => {
        expect(textOf(coreFailure(400, { message: "Must be a number at positions.0.qty", errorText: "Must be a number", path: "positions.0.qty" })))
            .toBe("Error: herp answered HTTP 400: Must be a number at positions.0.qty");
    });

    it("gives the details alone when the body holds no message", () => {
        expect(textOf(coreFailure(403, { reason: "delegated-scope" }))).toBe("Error: herp answered HTTP 403 (reason: delegated-scope)");
    });

    it("names the status alone when the body holds no text", () => {
        expect(textOf(coreFailure(403))).toBe("Error: herp answered HTTP 403.");
        expect(textOf(coreFailure(502, "<html>Bad gateway</html>"))).toBe("Error: herp answered HTTP 502.");
        expect(textOf(coreFailure(400, { message: { nested: true }, path: { no: "path" }, reason: "  " }))).toBe("Error: herp answered HTTP 400.");
    });

    it("falls back to the error message when the response has no status number", () => {
        expect(textOf(coreFailure("400", { message: "ignored" }))).toBe("Error: Request failed with status code 400");
    });

    it("never holds the key, the signature or the config of the failed call", () => {
        const text = JSON.stringify(errorResult(coreFailure(400, { message: "Value is required", config: { secret: "made-up-secret" } })));

        expect(text).not.toContain("made-up");
        expect(text).not.toContain("config");
    });
});
