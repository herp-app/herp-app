import { jest } from "@jest/globals";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import type { IEventLog } from "../../../system/eventLogs/EventLog.js";
import type User from "../../../system/user/User.js";
import TestSetup from "../../../../test/TestSetup.js";
import ContentGenerator from "../../../../test/ContentGenerator.js";
import { MockServer, MockSocket } from "../../../../test/socketHarness.js";
import * as Configs from "../../../serverconfig/index.js";
import UserService from "../../../system/user/UserService.js";
import EventLogService from "../../../system/eventLogs/EventLogService.js";
import { emitContentEvent } from "../../../system/eventLogs/emitContentEvent.js";
import EventNamespace from "./EventsNamespace.js";

/** The events the namespace delivered to `socket`. */
function logs(socket: MockSocket): IEventLog[] {
    return socket.received("log") as IEventLog[];
}

/** Lets a delivery that waits for the user's roles settle (see EventLogResolver). */
async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 20));
}

/** Signed the way UserService signs a refresh token: without the `access` claim. */
function refreshToken(user: User): string {
    return jwt.sign({ id: user._hid.toString(), jti: crypto.randomUUID() }, Configs.getServerConfigs().jwtSecret, { expiresIn: 3600 });
}

describe("EventNamespace: the /events stream", () => {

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
            await socket.trigger("disconnect");
            socket.stopTimers();
        }
        jest.restoreAllMocks();
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    /** Connects a socket that already carries `user`, or brings `handshakeToken` in its handshake. */
    async function connect(nspName: string, user?: User, handshakeToken?: string): Promise<MockSocket> {
        const server = new MockServer();
        new EventNamespace(server);
        const socket = new MockSocket(nspName);
        socket.User = user;
        socket.handshake.auth.token = handshakeToken;
        sockets.push(socket);
        await server.connect(socket);
        return socket;
    }

    function writeUser(hid: string): void {
        emitContentEvent({
            action: "update",
            bundle: "system",
            entity: "users",
            hid,
            before: { _hid: hid, realName: "Alice", password: "$2b$10$before" },
            after: { _hid: hid, realName: "Alicia", password: "$2b$10$after" },
            actor: hid,
        });
    }

    it("delivers nothing to a socket without a user", async () => {
        const socket = await connect("/events/content");

        writeUser("Content__system__users.6512bd43d9caa6e02c990b10");
        await settle();

        expect(logs(socket)).toHaveLength(0);
    });

    it("delivers a content event to an authenticated socket without the written documents", async () => {
        const user = test.createUser(ContentGenerator.users.user());
        const socket = await connect("/events/content", user);
        const hid = "Content__system__users.6512bd43d9caa6e02c990b11";

        writeUser(hid);
        await settle();

        const [delivered] = logs(socket);
        expect(delivered).toBeDefined();
        expect(delivered.source).toEqual(["content", "system", "users", hid]);
        expect(delivered.payload.content).toBe(hid);
        const data = delivered.payload.data as Record<string, unknown>;
        expect(data.actor).toBe(hid);
        expect(data).not.toHaveProperty("before");
        expect(data).not.toHaveProperty("after");
        expect(JSON.stringify(socket.emitted)).not.toContain("$2b$10$");
    });

    it("starts delivering once a refreshed token names the user", async () => {
        const user = test.createUser(ContentGenerator.users.user());
        const lookup = jest.spyOn(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const socket = await connect("/events/content");

        writeUser("Content__system__users.6512bd43d9caa6e02c990b12");
        await settle();
        expect(logs(socket)).toHaveLength(0);

        const token = jwt.sign({ id: user._hid.toString(), access: true }, Configs.getServerConfigs().jwtSecret, { expiresIn: 60 });
        await socket.trigger("update_token", `Bearer ${token}`);

        expect(lookup).toHaveBeenCalledWith(user._hid.toString());
        expect(socket.User).toBe(user);
        expect(socket.disconnected).toBe(false);

        writeUser("Content__system__users.6512bd43d9caa6e02c990b13");
        await settle();
        expect(logs(socket)).toHaveLength(1);
    });

    it("reloads the user on every refreshed token", async () => {
        const before = test.createUser(ContentGenerator.users.user());
        const after = test.createUser(ContentGenerator.users.user());
        jest.spyOn(UserService.getInstance(), "getUserById").mockResolvedValue(after);
        const socket = await connect("/events/content", before);

        const token = jwt.sign({ id: after._hid.toString(), access: true }, Configs.getServerConfigs().jwtSecret, { expiresIn: 60 });
        await socket.trigger("token", token);

        expect(socket.User).toBe(after);
    });

    it("ends the connection on an invalid refreshed token", async () => {
        const user = test.createUser(ContentGenerator.users.user());
        const socket = await connect("/events/content", user);

        await socket.trigger("update_token", "Bearer not-a-token");

        expect(socket.disconnected).toBe(true);
    });

    it("delivers nothing to a socket whose handshake brings a refresh token", async () => {
        const user = test.createUser(ContentGenerator.users.user());
        jest.spyOn(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const socket = await connect("/events/content", undefined, `Bearer ${refreshToken(user)}`);

        writeUser("Content__system__users.6acf551a84b11fab9a04af20");
        await settle();

        expect(socket.User).toBeUndefined();
        expect(logs(socket)).toHaveLength(0);
    });

    it("ends the connection when the refreshed token is a refresh token", async () => {
        const user = test.createUser(ContentGenerator.users.user());
        const socket = await connect("/events/content", user);

        await socket.trigger("update_token", `Bearer ${refreshToken(user)}`);

        expect(socket.disconnected).toBe(true);
    });

    it("keeps the user and loads it again on the next inbound event when a refresh could not load it", async () => {
        const before = test.createUser(ContentGenerator.users.user());
        const after = test.createUser(ContentGenerator.users.user());
        jest.spyOn(UserService.getInstance(), "getUserById")
            .mockRejectedValueOnce(new Error("database unavailable"))
            .mockResolvedValue(after);
        const socket = await connect("/events/content", before);

        const token = jwt.sign({ id: after._hid.toString(), access: true }, Configs.getServerConfigs().jwtSecret, { expiresIn: 60 });
        await socket.trigger("update_token", `Bearer ${token}`);
        expect(socket.User).toBe(before);
        expect(socket.disconnected).toBe(false);

        await socket.inbound(["presence-ping"]);
        expect(socket.User).toBe(after);
    });

    it("stops delivering after the socket disconnects", async () => {
        const user = test.createUser(ContentGenerator.users.user());
        const socket = await connect("/events/content", user);
        const off = jest.spyOn(EventLogService.getInstance(), "off");

        await socket.trigger("disconnect");
        writeUser("Content__system__users.6512bd43d9caa6e02c990b14");
        await settle();

        expect(off).toHaveBeenCalled();
        expect(logs(socket)).toHaveLength(0);
    });

    it("ends the connection of an api key that is revoked after the socket connected", async () => {
        jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "queueMicrotask"] });
        try {
            const user = test.createUser(ContentGenerator.users.user());
            const secret = crypto.randomBytes(24).toString("base64url");
            const nspName = "/events/content";
            const signature = crypto.createHmac("sha256", secret).update(`(request-target): ${nspName}\n`).digest("base64");
            type ApiKeyData = Awaited<ReturnType<UserService["getApiKeyData"]>>;
            const lookup = jest.spyOn(UserService.getInstance(), "getApiKeyData")
                .mockResolvedValue({ secret, name: "integration", _hid: "Content__system__userApiKeys.6ace024668df96107d6dd0a5", user });

            const server = new MockServer();
            new EventNamespace(server);
            const socket = new MockSocket(nspName);
            socket.handshake.auth.signature = `Signature keyId="6ace024668df96107d6dd0a5",algorithm="hmac-sha256",headers="(request-target)",signature="${signature}"`;
            sockets.push(socket);
            await server.connect(socket);
            expect(socket.disconnected).toBe(false);
            expect(socket.User).toBe(user);

            // Revoked: the key no longer verifies on the next background check, a minute later.
            lookup.mockResolvedValue(undefined as unknown as ApiKeyData);
            await jest.advanceTimersByTimeAsync(59_000);
            expect(socket.disconnected).toBe(false);
            await jest.advanceTimersByTimeAsync(1_000);
            expect(socket.disconnected).toBe(true);
        } finally {
            jest.useRealTimers();
        }
    });
});
