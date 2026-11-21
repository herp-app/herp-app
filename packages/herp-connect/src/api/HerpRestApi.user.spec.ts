import { jest, describe, it, expect, beforeEach, afterEach } from "@jest/globals";
import axios from "axios";
import * as Crypto from "node:crypto";
import HerpConnect from "../HerpConnect.js";
import { runInTenant } from "../tenantScope.js";

/**
 * @file Specs of the connector views a delegated user token and another app's api need:
 * `asUser` sends the token on every REST call and covers it by the app's signature (three signed
 * lines), never caches, shares the parent's connection object and refuses websockets; the parent
 * keeps signing exactly as before; `appApi` reaches another app through the core's proxy prefix.
 */

const USER_TOKEN = "header.payload.signature";

function connectionDetails() {
    return {
        apiKey: "test-key",
        apiSecret: "test-secret",
        host: "http://localhost",
        port: 5050,
        routePrefix: "/api",
    };
}

type Config = { headers: Record<string, string> };

/** The Authorization the core verifies: the HMAC over `(request-target)`, `host` and, with a token, the token line. */
function expectedAuthorization(method: string, path: string, credentials: { key: string; secret: string; userToken?: string }): string {
    const lines = [`(request-target): ${method} ${path}`, "host: localhost:5050"];
    if (credentials.userToken) {
        lines.push(`x-herp-user-token: ${credentials.userToken}`);
    }
    const signature = Crypto.createHmac("sha256", credentials.secret).update(lines.join("\n")).digest("base64");
    const headers = credentials.userToken ? "(request-target) host x-herp-user-token" : "(request-target) host";
    return `Signature keyId="${credentials.key}",algorithm="hmac-sha256",headers="${headers}",signature="${signature}"`;
}

describe("HerpConnect acting as a user", () => {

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

    const headersOfGet = (call: number) => (getSpy.mock.calls[call]?.[1] as Config).headers;
    const headersOfPost = (call: number) => (postSpy.mock.calls[call]?.[2] as Config).headers;
    const headersOfPut = (call: number) => (putSpy.mock.calls[call]?.[2] as Config).headers;
    const headersOfDelete = (call: number) => (deleteSpy.mock.calls[call]?.[1] as Config).headers;

    it("sends the token on every call and signs it as the third line", async () => {
        const user = new HerpConnect(connectionDetails()).asUser(USER_TOKEN);
        const credentials = { key: "test-key", secret: "test-secret", userToken: USER_TOKEN };

        await user.rest.get("/content/crm/notes");
        await user.rest.getBinary("/assets/1/blob");
        await user.rest.post("/content/crm/notes", {});
        await user.rest.put("/content/crm/notes/1", {});
        await user.rest.delete("/content/crm/notes/1");

        expect(headersOfGet(0)).toEqual({
            Authorization: expectedAuthorization("get", "/api/content/crm/notes", credentials),
            "x-herp-user-token": USER_TOKEN,
        });
        expect(headersOfGet(1)).toEqual({
            Authorization: expectedAuthorization("get", "/api/assets/1/blob", credentials),
            "x-herp-user-token": USER_TOKEN,
        });
        expect(headersOfPost(0)).toEqual({
            Authorization: expectedAuthorization("post", "/api/content/crm/notes", credentials),
            "x-herp-user-token": USER_TOKEN,
        });
        expect(headersOfPut(0)).toEqual({
            Authorization: expectedAuthorization("put", "/api/content/crm/notes/1", credentials),
            "x-herp-user-token": USER_TOKEN,
        });
        expect(headersOfDelete(0)).toEqual({
            Authorization: expectedAuthorization("delete", "/api/content/crm/notes/1", credentials),
            "x-herp-user-token": USER_TOKEN,
        });
        expect(headersOfPost(0).Authorization).toContain('headers="(request-target) host x-herp-user-token"');
        expect(getSpy.mock.calls[0]?.[0]).toBe("http://localhost:5050/api/content/crm/notes");
    });

    it("keeps the call's tenant next to the token", async () => {
        const user = new HerpConnect(connectionDetails()).asUser(USER_TOKEN);

        await runInTenant("tenant-b", () => user.rest.post("/content/crm/notes", {}));

        expect(headersOfPost(0)["x-tenant"]).toBe("tenant-b");
        expect(headersOfPost(0)["x-herp-user-token"]).toBe(USER_TOKEN);
    });

    it("leaves the parent connector unchanged: no token, the same signature as before", async () => {
        const parent = new HerpConnect(connectionDetails());
        parent.asUser(USER_TOKEN);

        await parent.rest.get("/content/crm/notes", { limit: 2 });
        await parent.rest.post("/content/crm/notes", {});

        expect(headersOfGet(0)).toEqual({
            Authorization: expectedAuthorization("get", "/api/content/crm/notes?limit=2", { key: "test-key", secret: "test-secret" }),
        });
        expect(headersOfPost(0)).toEqual({
            Authorization: expectedAuthorization("post", "/api/content/crm/notes", { key: "test-key", secret: "test-secret" }),
        });
    });

    it("never caches the user's reads, while the parent still does", async () => {
        const parent = new HerpConnect(connectionDetails());
        const user = parent.asUser(USER_TOKEN);

        await user.rest.get("/content/crm/notes");
        await user.rest.get("/content/crm/notes");
        expect(getSpy).toHaveBeenCalledTimes(2);

        await parent.rest.get("/content/crm/notes");
        await parent.rest.get("/content/crm/notes");
        expect(getSpy).toHaveBeenCalledTimes(3);
    });

    it("starts no cache timer for its views, which an app builds per request", () => {
        jest.useFakeTimers();
        try {
            const parent = new HerpConnect(connectionDetails());
            const timers = jest.getTimerCount();

            parent.asUser(USER_TOKEN);
            parent.appApi("mcp.herp.app");

            expect(jest.getTimerCount()).toBe(timers);
        } finally {
            jest.useRealTimers();
        }
    });

    it("signs with the credentials an install writes into the parent's connection afterwards", async () => {
        const parent = new HerpConnect(connectionDetails());
        const user = parent.asUser(USER_TOKEN);

        // What HerpAppInstance does on POST /install: in place, on the shared connection object.
        parent.config.apiKey = "installed-key";
        parent.config.apiSecret = "installed-secret";
        await user.rest.get("/content/crm/notes");

        expect(headersOfGet(0).Authorization).toBe(
            expectedAuthorization("get", "/api/content/crm/notes", { key: "installed-key", secret: "installed-secret", userToken: USER_TOKEN }),
        );
    });

    it("refuses websockets and an empty token", () => {
        const user = new HerpConnect(connectionDetails()).asUser(USER_TOKEN);

        expect(() => user.websocket).toThrow(/REST only/);
        expect(() => new HerpConnect(connectionDetails()).asUser("")).toThrow(/user token/);
    });

    it("reaches another app's api through the core's proxy, signed for that path", async () => {
        const parent = new HerpConnect(connectionDetails());

        await parent.appApi("mcp.herp.app").post("/mcp", { method: "tools/list" });

        expect(postSpy.mock.calls[0]?.[0]).toBe("http://localhost:5050/apps/mcp-herp-app/api/mcp");
        expect(headersOfPost(0)).toEqual({
            Authorization: expectedAuthorization("post", "/apps/mcp-herp-app/api/mcp", { key: "test-key", secret: "test-secret" }),
        });
    });

    it("carries the user token on to another app's api when asked from the user's connector", async () => {
        const user = new HerpConnect(connectionDetails()).asUser(USER_TOKEN);

        await user.appApi("mcp.herp.app").get("/tools");
        await user.appApi("mcp.herp.app").get("/tools");

        expect(getSpy).toHaveBeenCalledTimes(2);
        expect(getSpy.mock.calls[0]?.[0]).toBe("http://localhost:5050/apps/mcp-herp-app/api/tools");
        expect(headersOfGet(0)).toEqual({
            Authorization: expectedAuthorization("get", "/apps/mcp-herp-app/api/tools", { key: "test-key", secret: "test-secret", userToken: USER_TOKEN }),
            "x-herp-user-token": USER_TOKEN,
        });
    });
});
