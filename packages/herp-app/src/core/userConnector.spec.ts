import { afterEach, describe, expect, it, jest } from "@jest/globals";
import Fastify from "fastify";
import HerpConnect from "herp-connect";
import type { IAppNodeExecuteRequest } from "../runtime/HerpAppNode.js";
import { userConnectorOf } from "./userConnector.js";

/**
 * @file Specs of the connector acting as the user a request comes from: the token is read from a
 * route's headers (as the core's proxy forwards it) or from a node's `userToken`, handed to
 * HerpConnect.asUser, and nothing comes back when the request carries no token.
 */

const USER_TOKEN = "header.payload.signature";

function connector(): HerpConnect {
    return new HerpConnect({ apiKey: "test-key", apiSecret: "test-secret", host: "http://localhost", port: 5050, routePrefix: "/api" });
}

describe("userConnectorOf", () => {

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it("acts as the user whose token a route's request carries", async () => {
        const app = connector();
        const asUser = jest.spyOn(app, "asUser");
        const server = Fastify();
        server.get("/mine", async (request) => {
            const user = userConnectorOf(app, request);
            return { acting: user !== undefined && user !== app };
        });

        const withToken = await server.inject({ method: "GET", url: "/mine", headers: { "x-herp-user-token": USER_TOKEN } });
        const without = await server.inject({ method: "GET", url: "/mine" });

        expect(withToken.json()).toEqual({ acting: true });
        expect(without.json()).toEqual({ acting: false });
        expect(asUser.mock.calls).toEqual([[USER_TOKEN]]);
        await server.close();
    });

    it("reads the first of a repeated header and ignores a blank one", () => {
        const app = connector();
        const asUser = jest.spyOn(app, "asUser");

        expect(userConnectorOf(app, { headers: { "x-herp-user-token": [USER_TOKEN, "other"] } })).toBeDefined();
        expect(userConnectorOf(app, { headers: { "x-herp-user-token": "  " } })).toBeUndefined();
        expect(asUser.mock.calls).toEqual([[USER_TOKEN]]);
    });

    it("acts as the job's user a node's execute request names", () => {
        const app = connector();
        const asUser = jest.spyOn(app, "asUser");
        const request: IAppNodeExecuteRequest<Record<string, unknown>, Record<string, unknown>> = {
            jobId: "job-1",
            nodeId: "n7",
            idempotencyKey: "job-1:n7:1",
            config: {},
            inputs: {},
            callback: { jobId: "job-1", token: "resume-token" },
            userToken: USER_TOKEN,
        };

        const user = userConnectorOf(app, request);

        expect(asUser.mock.calls).toEqual([[USER_TOKEN]]);
        // A user connector: REST only.
        expect(() => user?.websocket).toThrow(/REST only/);
    });

    it("gives nothing when the request carries no token", () => {
        const app = connector();
        const asUser = jest.spyOn(app, "asUser");

        expect(userConnectorOf(app, { headers: {} })).toBeUndefined();
        expect(userConnectorOf(app, { userToken: undefined })).toBeUndefined();
        expect(userConnectorOf(app, { userToken: "" })).toBeUndefined();
        expect(asUser).not.toHaveBeenCalled();
    });
});
