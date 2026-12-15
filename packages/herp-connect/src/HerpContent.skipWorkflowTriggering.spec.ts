import { jest, describe, it, expect, afterEach } from "@jest/globals";
import axios from "axios";
import * as Crypto from "node:crypto";
import HerpConnect from "./HerpConnect.js";

/**
 * @file Specs of the content client's writes that start no workflow: `skipWorkflowTriggering: true`
 * sends `?skipWorkflowTriggering=true` in the signed request target of a create, an update and a
 * delete, beside `skipVersion` on an update, and a write without the option sends no flag. The
 * BaseCollection create and delete pass the option on like the raw calls. An update that keeps the
 * record's audit fields sends `keepAuditFields=true` the same way, after the other flags.
 */

const connectionDetails = {
    apiKey: "test-key",
    apiSecret: "test-secret",
    host: "http://localhost",
    port: 5050,
    routePrefix: "/api",
};

const RECORD = "Content__email__conversations.6ad000000000000000000001";
const LIST = "/content/email/conversations";
const PATH = `${LIST}/${RECORD}`;
const FLAG = "?skipWorkflowTriggering=true";

type Config = { headers: Record<string, string> };

/** The signature HerpRestApi sends for the given method and request target. */
function signatureOf(method: string, target: string): string {
    const signingString = `(request-target): ${method} ${target}\nhost: localhost:5050`;
    const signature = Crypto.createHmac("sha256", connectionDetails.apiSecret).update(signingString).digest("base64");
    return `Signature keyId="${connectionDetails.apiKey}",algorithm="hmac-sha256",headers="(request-target) host",signature="${signature}"`;
}

const ANSWER = { data: { _hid: RECORD, summary: "x" }, status: 200 } as never;

describe("HerpContent writes without workflow triggers", () => {

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it("sends the flag as a signed query flag on a create, the content as the body", async () => {
        const postSpy = jest.spyOn(axios, "post").mockResolvedValue(ANSWER);
        const connector = new HerpConnect(connectionDetails);

        await connector.content.createRaw("email", "conversations", { summary: "x" }, { skipWorkflowTriggering: true });

        const [url, body, config] = postSpy.mock.calls[0] ?? [];
        expect(url).toBe(`http://localhost:5050/api${LIST}${FLAG}`);
        expect(body).toEqual({ summary: "x" });
        expect((config as Config).headers.Authorization).toBe(signatureOf("post", `/api${LIST}${FLAG}`));
    });

    it("sends it on an update, beside skipVersion", async () => {
        const putSpy = jest.spyOn(axios, "put").mockResolvedValue(ANSWER);
        const connector = new HerpConnect(connectionDetails);

        await connector.content.updateRaw(RECORD, { summary: "x" }, { skipWorkflowTriggering: true });
        await connector.content.updateRaw(RECORD, { summary: "x" }, { skipVersion: true, skipWorkflowTriggering: true });

        expect(putSpy.mock.calls.map((call) => call[0])).toEqual([
            `http://localhost:5050/api${PATH}${FLAG}`,
            `http://localhost:5050/api${PATH}?skipVersion=true&skipWorkflowTriggering=true`,
        ]);
        expect((putSpy.mock.calls[1]?.[2] as Config).headers.Authorization)
            .toBe(signatureOf("put", `/api${PATH}?skipVersion=true&skipWorkflowTriggering=true`));
    });

    it("sends it on a delete and keeps the tenant option beside it", async () => {
        const deleteSpy = jest.spyOn(axios, "delete").mockResolvedValue(ANSWER);
        const connector = new HerpConnect(connectionDetails);

        await connector.content.deleteRaw(RECORD, { skipWorkflowTriggering: true, tenant: "tenant-b" });

        const [url, config] = deleteSpy.mock.calls[0] ?? [];
        expect(url).toBe(`http://localhost:5050/api${PATH}${FLAG}`);
        expect((config as Config).headers["x-tenant"]).toBe("tenant-b");
        expect((config as Config).headers.Authorization).toBe(signatureOf("delete", `/api${PATH}${FLAG}`));
    });

    it("sends no flag without the option or with skipWorkflowTriggering: false", async () => {
        const postSpy = jest.spyOn(axios, "post").mockResolvedValue(ANSWER);
        const deleteSpy = jest.spyOn(axios, "delete").mockResolvedValue(ANSWER);
        const connector = new HerpConnect(connectionDetails);

        await connector.content.createRaw("email", "conversations", { summary: "x" });
        await connector.content.createRaw("email", "conversations", { summary: "x" }, { skipWorkflowTriggering: false });
        await connector.content.deleteRaw(RECORD);

        expect(postSpy.mock.calls.map((call) => call[0])).toEqual([
            `http://localhost:5050/api${LIST}`,
            `http://localhost:5050/api${LIST}`,
        ]);
        expect(deleteSpy.mock.calls[0]?.[0]).toBe(`http://localhost:5050/api${PATH}`);
    });

    it("passes the option through the BaseCollection create and delete", async () => {
        const postSpy = jest.spyOn(axios, "post").mockResolvedValue(ANSWER);
        const deleteSpy = jest.spyOn(axios, "delete").mockResolvedValue(ANSWER);
        const connector = new HerpConnect(connectionDetails);

        const created = await connector.content.create("email", "conversations", { summary: "x" }, { skipWorkflowTriggering: true });
        await connector.content.delete(RECORD, { skipWorkflowTriggering: true });

        expect(postSpy.mock.calls[0]?.[0]).toBe(`http://localhost:5050/api${LIST}${FLAG}`);
        expect(deleteSpy.mock.calls[0]?.[0]).toBe(`http://localhost:5050/api${PATH}${FLAG}`);
        expect(created.values.summary).toBe("x");
    });

    it("sends keepAuditFields as a signed query flag on an update, beside the other flags", async () => {
        const putSpy = jest.spyOn(axios, "put").mockResolvedValue(ANSWER);
        const connector = new HerpConnect(connectionDetails);

        await connector.content.updateRaw(RECORD, { summary: "x" }, { keepAuditFields: true });
        await connector.content.updateRaw(RECORD, { summary: "x" }, { skipWorkflowTriggering: true, keepAuditFields: true });
        await connector.content.updateRaw(RECORD, { summary: "x" }, { keepAuditFields: false });

        const both = `${PATH}?skipWorkflowTriggering=true&keepAuditFields=true`;
        expect(putSpy.mock.calls.map((call) => call[0])).toEqual([
            `http://localhost:5050/api${PATH}?keepAuditFields=true`,
            `http://localhost:5050/api${both}`,
            `http://localhost:5050/api${PATH}`,
        ]);
        expect((putSpy.mock.calls[1]?.[2] as Config).headers.Authorization).toBe(signatureOf("put", `/api${both}`));
    });
});
