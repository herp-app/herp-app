import { jest, describe, it, expect, beforeEach, afterEach } from "@jest/globals";
import axios from "axios";
import HerpConnect from "./HerpConnect.js";

/**
 * @file Specs of the content client's label and secret reads with call options: the abort `signal`
 * and the tenant given to `getLabel` and `revealSecret` reach their HTTP call, and both still work
 * without options.
 */

const connectionDetails = {
    apiKey: "test-key",
    apiSecret: "test-secret",
    host: "http://localhost",
    port: 5050,
    routePrefix: "/api",
};

const RECORD = "Content__crm__customers.6ad000000000000000000001";

type Config = { headers: Record<string, string>; signal?: AbortSignal };

describe("HerpContent reads with call options", () => {

    let getSpy: jest.SpiedFunction<typeof axios.get>;
    let postSpy: jest.SpiedFunction<typeof axios.post>;

    beforeEach(() => {
        getSpy = jest.spyOn(axios, "get").mockResolvedValue({ data: { _hid: RECORD, name: "Anna" }, status: 200 } as never);
        postSpy = jest.spyOn(axios, "post").mockResolvedValue({ data: { value: "sk-secret" }, status: 200 } as never);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it("getLabel hands the signal and the tenant to its GET", async () => {
        const connector = new HerpConnect(connectionDetails);
        const signal = new AbortController().signal;

        await expect(connector.content.getLabel(RECORD, { signal, tenant: "tenant-b" })).resolves.toBe("Anna");

        const config = getSpy.mock.calls[0]?.[1] as Config;
        expect(config.signal).toBe(signal);
        expect(config.headers["x-tenant"]).toBe("tenant-b");
    });

    it("revealSecret hands the signal to its POST", async () => {
        const connector = new HerpConnect(connectionDetails);
        const signal = new AbortController().signal;

        await expect(connector.content.revealSecret(RECORD, ["apiKey"], { signal })).resolves.toBe("sk-secret");

        const [url, body, config] = postSpy.mock.calls[0] ?? [];
        expect(url).toBe("http://localhost:5050/api/secrets/reveal");
        expect(body).toEqual({ owner: RECORD, path: ["apiKey"] });
        expect((config as Config).signal).toBe(signal);
    });

    it("both read without options as before", async () => {
        const connector = new HerpConnect(connectionDetails);

        await expect(connector.content.getLabel(RECORD)).resolves.toBe("Anna");
        await expect(connector.content.revealSecret(RECORD, ["apiKey"])).resolves.toBe("sk-secret");

        expect((getSpy.mock.calls[0]?.[1] as Config).signal).toBeUndefined();
        expect((postSpy.mock.calls[0]?.[2] as Config).signal).toBeUndefined();
    });
});
