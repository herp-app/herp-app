import { jest } from "@jest/globals";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import type User from "../../system/user/User.js";
import TestSetup from "../../../test/TestSetup.js";
import ContentGenerator from "../../../test/ContentGenerator.js";
import { MockServer, MockSocket } from "../../../test/socketHarness.js";
import * as Configs from "../../serverconfig/index.js";
import UserService from "../../system/user/UserService.js";
import NamespaceSocket from "./NamespaceSocket.js";

/** A namespace without listeners of its own: its sockets go through NamespaceSocket's authentication only. */
class ProbeNamespace extends NamespaceSocket {}

/** Signed the way UserService signs the tokens it hands out at login. */
function accessToken(user: User, claims: Record<string, unknown> = {}): string {
    return jwt.sign({ id: user._hid.toString(), access: true, ...claims }, Configs.getServerConfigs().jwtSecret, { expiresIn: 60 });
}

function refreshToken(user: User): string {
    return jwt.sign({ id: user._hid.toString(), jti: crypto.randomUUID() }, Configs.getServerConfigs().jwtSecret, { expiresIn: 3600 });
}

describe("NamespaceSocket: a socket authenticates with an access token", () => {

    const test = new TestSetup();
    const sockets: MockSocket[] = [];

    beforeAll(async () => {
        await test.beforeAll();
    });

    beforeEach(async () => {
        await test.beforeEach();
    });

    afterEach(async () => {
        for (const socket of sockets.splice(0)) {
            socket.stopTimers();
        }
        jest.restoreAllMocks();
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    /** Connects a socket that brings `token` in its handshake, or already carries `user`. */
    async function connect(options: { token?: string; user?: User }): Promise<MockSocket> {
        const server = new MockServer();
        new ProbeNamespace(server as unknown as ConstructorParameters<typeof ProbeNamespace>[0], "/probe");
        const socket = new MockSocket("/probe");
        socket.User = options.user;
        socket.handshake.auth.token = options.token;
        sockets.push(socket);
        await server.connect(socket);
        return socket;
    }

    it("loads the user the handshake's access token names", async () => {
        const user = test.createUser(ContentGenerator.users.user());
        const lookup = jest.spyOn(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const socket = await connect({ token: `Bearer ${accessToken(user)}` });

        expect(lookup).toHaveBeenCalledWith(user._hid.toString());
        expect(socket.User).toBe(user);
        expect(socket.received("unauthenticated")).toHaveLength(0);
    });

    it("does not take the refresh token for authentication, neither at the handshake nor on a later event", async () => {
        const user = test.createUser(ContentGenerator.users.user());
        const lookup = jest.spyOn(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const socket = await connect({ token: `Bearer ${refreshToken(user)}` });
        await socket.inbound(["presence-ping"]);

        expect(socket.User).toBeUndefined();
        expect(socket.received("unauthenticated")).toEqual([[], ["presence-ping"]]);
        expect(lookup).not.toHaveBeenCalled();
    });

    it("does not take an embedded token, which is bound to one app's api", async () => {
        const user = test.createUser(ContentGenerator.users.user());
        const lookup = jest.spyOn(UserService.getInstance(), "getUserById").mockResolvedValue(user);

        const socket = await connect({ token: `Bearer ${accessToken(user, { embedded: true, sid: "shop" })}` });

        expect(socket.User).toBeUndefined();
        expect(socket.received("unauthenticated")).toEqual([[]]);
        expect(lookup).not.toHaveBeenCalled();
    });

    it("ends the connection when the socket still holds only a refresh token after the grace period", async () => {
        jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "queueMicrotask"] });
        try {
            const user = test.createUser(ContentGenerator.users.user());
            const socket = await connect({ token: `Bearer ${refreshToken(user)}` });
            expect(socket.disconnected).toBe(false);

            await jest.advanceTimersByTimeAsync(1_500);

            expect(socket.disconnected).toBe(true);
        } finally {
            jest.useRealTimers();
        }
    });

    it("ends the connection when the client sends the refresh token as its refreshed token", async () => {
        const user = test.createUser(ContentGenerator.users.user());
        const lookup = jest.spyOn(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const socket = await connect({ user });

        await socket.trigger("update_token", `Bearer ${refreshToken(user)}`);

        expect(socket.disconnected).toBe(true);
        expect(lookup).not.toHaveBeenCalled();
    });

    it("goes on with the user it has while a refreshed token's user cannot be loaded, and loads it once it can", async () => {
        const before = test.createUser(ContentGenerator.users.user());
        const after = test.createUser(ContentGenerator.users.user());
        jest.spyOn(UserService.getInstance(), "getUserById")
            .mockRejectedValueOnce(new Error("database unavailable"))
            .mockRejectedValueOnce(new Error("database unavailable"))
            .mockResolvedValue(after);
        const socket = await connect({ user: before });

        await socket.trigger("update_token", `Bearer ${accessToken(after)}`);
        await socket.inbound(["presence-ping"]);

        expect(socket.User).toBe(before);
        expect(socket.disconnected).toBe(false);
        expect(socket.received("unauthenticated")).toHaveLength(0);

        await socket.inbound(["presence-ping"]);

        expect(socket.User).toBe(after);
    });
});
