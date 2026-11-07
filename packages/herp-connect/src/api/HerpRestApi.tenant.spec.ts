import { jest, describe, it, expect, beforeEach, afterEach } from "@jest/globals";
import axios from "axios";
import HerpRestApi from "./HerpRestApi.js";
import { runInTenant } from "../tenantScope.js";

/**
 * @file Specs of the tenant every REST call goes to: the one it names, else
 * the tenant of the work in progress (a workflow node's job), else none — and
 * `null` asking for the installation's default on purpose.
 */

const connectionDetails = {
    apiKey: "test-key",
    apiSecret: "test-secret",
    host: "http://localhost",
    port: 5050,
    routePrefix: "/api",
};

type Config = { headers: Record<string, string> };

describe("HerpRestApi tenant", () => {

    let getSpy: jest.SpiedFunction<typeof axios.get>;
    let postSpy: jest.SpiedFunction<typeof axios.post>;
    let putSpy: jest.SpiedFunction<typeof axios.put>;
    let deleteSpy: jest.SpiedFunction<typeof axios.delete>;

    beforeEach(() => {
        getSpy = jest.spyOn(axios, "get").mockResolvedValue({ data: new ArrayBuffer(0), status: 200, headers: {} } as never);
        postSpy = jest.spyOn(axios, "post").mockResolvedValue({ data: {}, status: 201 } as never);
        putSpy = jest.spyOn(axios, "put").mockResolvedValue({ data: {}, status: 200 } as never);
        deleteSpy = jest.spyOn(axios, "delete").mockResolvedValue({ data: {}, status: 200 } as never);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    const tenantOfGet = (call: number) => (getSpy.mock.calls[call]?.[1] as Config).headers["x-tenant"];

    it("sends no tenant outside a piece of work — the installation's default", async () => {
        const api = new HerpRestApi(connectionDetails);

        await api.get("/content/email/mail");
        await api.post("/content/email/mail", {});

        expect(tenantOfGet(0)).toBeUndefined();
        expect((postSpy.mock.calls[0]?.[2] as Config).headers["x-tenant"]).toBeUndefined();
    });

    it("sends the tenant of the work in progress on reads and writes alike", async () => {
        const api = new HerpRestApi(connectionDetails);

        await runInTenant("tenant-b", async () => {
            await api.get("/content/email/mail");
            await api.getBinary("/assets/1/blob");
            await api.post("/content/email/mail", {});
            await api.put("/content/email/mail/1", {});
            await api.delete("/content/email/mail/1");
        });

        expect(tenantOfGet(0)).toBe("tenant-b");
        expect(tenantOfGet(1)).toBe("tenant-b");
        expect((postSpy.mock.calls[0]?.[2] as Config).headers["x-tenant"]).toBe("tenant-b");
        expect((putSpy.mock.calls[0]?.[2] as Config).headers["x-tenant"]).toBe("tenant-b");
        expect((deleteSpy.mock.calls[0]?.[1] as Config).headers["x-tenant"]).toBe("tenant-b");
    });

    it("lets a named tenant win, and null ask for the default tenant on purpose", async () => {
        const api = new HerpRestApi(connectionDetails, { enabled: false });

        await runInTenant("tenant-b", async () => {
            await api.get("/content/email/mail", undefined, { tenant: "tenant-c" });
            await api.get("/content/email/mail", undefined, { tenant: null });
            await api.post("/content/email/mail", {}, { tenant: null });
        });

        expect(tenantOfGet(0)).toBe("tenant-c");
        expect(tenantOfGet(1)).toBeUndefined();
        expect((postSpy.mock.calls[0]?.[2] as Config).headers["x-tenant"]).toBeUndefined();
    });

    it("never hands one tenant's cached answer to another", async () => {
        const api = new HerpRestApi(connectionDetails);

        await runInTenant("tenant-b", () => api.get("/content/email/mail"));
        await runInTenant("tenant-c", () => api.get("/content/email/mail"));
        await runInTenant("tenant-b", () => api.get("/content/email/mail"));

        expect(getSpy).toHaveBeenCalledTimes(2);
    });
});
