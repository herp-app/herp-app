import { jest, describe, it, expect, beforeEach, afterEach } from "@jest/globals";
import axios from "axios";
import * as Crypto from "node:crypto";
import HerpConnect from "./HerpConnect.js";

/**
 * @file Specs of the content client's update without a version: `skipVersion: true` sends
 * `?skipVersion=true` in the signed request target while the body stays the content, the tenant
 * option keeps working beside it, and an update without the option sends no flag — on the raw
 * call and on the BaseCollection one alike.
 */

const connectionDetails = {
    apiKey: "test-key",
    apiSecret: "test-secret",
    host: "http://localhost",
    port: 5050,
    routePrefix: "/api",
};

const RECORD = "Content__email__conversations.6ad000000000000000000001";
const PATH = `/content/email/conversations/${RECORD}`;

type Config = { headers: Record<string, string> };

/** The signature HerpRestApi sends for a PUT of the given request target. */
function signatureOf(target: string): string {
    const signingString = `(request-target): put ${target}\nhost: localhost:5050`;
    const signature = Crypto.createHmac("sha256", connectionDetails.apiSecret).update(signingString).digest("base64");
    return `Signature keyId="${connectionDetails.apiKey}",algorithm="hmac-sha256",headers="(request-target) host",signature="${signature}"`;
}

describe("HerpContent update", () => {

    let putSpy: jest.SpiedFunction<typeof axios.put>;

    beforeEach(() => {
        putSpy = jest.spyOn(axios, "put").mockResolvedValue({ data: { _hid: RECORD, summary: "Two mails" }, status: 200 } as never);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it("sends skipVersion as a signed query flag and the content as the body", async () => {
        const connector = new HerpConnect(connectionDetails);

        const result = await connector.content.updateRaw(RECORD, { summary: "Two mails" }, { skipVersion: true });

        const [url, body, config] = putSpy.mock.calls[0] ?? [];
        expect(url).toBe(`http://localhost:5050/api${PATH}?skipVersion=true`);
        expect(body).toEqual({ summary: "Two mails" });
        expect((config as Config).headers.Authorization).toBe(signatureOf(`/api${PATH}?skipVersion=true`));
        expect(result).toEqual({ _hid: RECORD, summary: "Two mails" });
    });

    it("keeps the tenant option beside the flag", async () => {
        const connector = new HerpConnect(connectionDetails);

        await connector.content.updateRaw(RECORD, { summary: "x" }, { skipVersion: true, tenant: "tenant-b" });

        expect((putSpy.mock.calls[0]?.[2] as Config).headers["x-tenant"]).toBe("tenant-b");
    });

    it("sends no flag without the option or with skipVersion: false", async () => {
        const connector = new HerpConnect(connectionDetails);

        await connector.content.updateRaw(RECORD, { summary: "x" });
        await connector.content.updateRaw(RECORD, { summary: "x" }, { skipVersion: false });

        expect(putSpy.mock.calls.map((call) => call[0])).toEqual([
            `http://localhost:5050/api${PATH}`,
            `http://localhost:5050/api${PATH}`,
        ]);
        expect((putSpy.mock.calls[0]?.[2] as Config).headers.Authorization).toBe(signatureOf(`/api${PATH}`));
    });

    it("passes the option through the BaseCollection update", async () => {
        const connector = new HerpConnect(connectionDetails);

        const record = await connector.content.update(RECORD, { summary: "Two mails" }, { skipVersion: true });

        expect(putSpy.mock.calls[0]?.[0]).toBe(`http://localhost:5050/api${PATH}?skipVersion=true`);
        expect(record.values.summary).toBe("Two mails");
    });
});
