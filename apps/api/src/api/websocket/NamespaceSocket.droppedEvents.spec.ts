import { jest } from "@jest/globals";
import jwt from "jsonwebtoken";
import type { Socket } from "socket.io";
import type User from "../../system/user/User.js";
import TestSetup from "../../../test/TestSetup.js";
import ContentGenerator from "../../../test/ContentGenerator.js";
import { MockServer, MockSocket } from "../../../test/socketHarness.js";
import * as Configs from "../../serverconfig/index.js";
import SystemLogMessageService from "../../system/systemLogMessages/SystemLogMessageService.js";
import type Role from "../../system/user/Role.js";
import NamespaceSocket from "./NamespaceSocket.js";
import ContextsNamespace from "./namespaces/ContextNamespace.js";

/**
 * @file Unit tests of NamespaceSocket's report of a dropped client change: a patch or form values
 * sent before the namespace listens to them (its room is not joined yet) go into the system log,
 * once per socket; an early patch the room seed carries, an early `sync-1` / `presence-ping`, and
 * events with a listener are not reported, and nothing changes for the events themselves. Also
 * against the real ContextsNamespace, whose join waits for the user's roles.
 */

type NamespaceServer = ConstructorParameters<typeof NamespaceSocket>[0];

/**
 * A room namespace like ContextNamespace: holds `document-default`, which starts the join, and
 * listens to the room's events only once the spec lets the join finish.
 */
class RoomNamespace extends NamespaceSocket {
    public readonly received: Array<{ event: string; payload: unknown }> = [];
    private readonly _pendingJoins: Array<() => void> = [];

    constructor(ws: NamespaceServer) {
        super(ws, "/room", { holdUntilReady: ["document-default"] });
    }

    /** Finishes the joins started so far: their sockets' room listeners exist from now on. */
    public finishJoins(): void {
        for (const finish of this._pendingJoins.splice(0)) {
            finish();
        }
    }

    protected _socket(socket: Socket): void {
        if (!socket.User) {
            return;
        }
        socket.on("document-default", () => {
            this._pendingJoins.push(() => {
                for (const event of ["document-patch", "set-values", "sync-1", "presence-ping"]) {
                    socket.on(event, (payload: unknown) => {
                        this.received.push({ event, payload });
                    });
                }
            });
        });
        this._releaseHeldEvents(socket);
    }
}

function accessToken(user: User): string {
    return jwt.sign({ id: user._hid.toString(), access: true }, Configs.getServerConfigs().jwtSecret, { expiresIn: 60 });
}

const PATCH = { id: "p1", fromVersion: 0, toVersion: 1, operations: [] };

describe("NamespaceSocket: a client change dropped before the room listens", () => {

    const test = new TestSetup();
    const sockets: MockSocket[] = [];
    let log: jest.SpiedFunction<SystemLogMessageService["log"]>;

    beforeAll(async () => {
        await test.beforeAll();
    });

    beforeEach(async () => {
        await test.beforeEach();
        log = jest.spyOn(SystemLogMessageService.getInstance(), "log").mockImplementation((options) => ({
            id: "log", timestamp: "", category: "administration", readableOnUi: false, ...options,
        }));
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

    /** A room namespace and a connected socket of a signed-in user (or of nobody). */
    async function connect(options: { signedIn?: boolean; server?: { mock: MockServer; namespace: RoomNamespace } } = {}) {
        const mock = options.server?.mock ?? new MockServer();
        const namespace = options.server?.namespace ?? new RoomNamespace(mock as unknown as NamespaceServer);
        const socket = new MockSocket("/room");
        if (options.signedIn !== false) {
            const user = test.createUser(ContentGenerator.users.user());
            socket.User = user;
            socket.handshake.auth.token = `Bearer ${accessToken(user)}`;
        }
        sockets.push(socket);
        await mock.connect(socket);
        return { socket, namespace, server: { mock, namespace } };
    }

    function messages(): string[] {
        return log.mock.calls.map(([options]) => options.message);
    }

    it("reports the first patch sent after the room seed but before the join, once per socket", async () => {
        const { socket, namespace } = await connect();

        await socket.deliver(["document-default", { data: {} }]);
        await socket.deliver(["document-patch", PATCH]);
        await socket.deliver(["set-values", { title: "x" }]);
        await socket.deliver(["document-patch", PATCH]);

        expect(log).toHaveBeenCalledTimes(1);
        expect(log.mock.calls[0][0]).toMatchObject({ variant: "warning", source: "server", category: "administration", readableOnUi: false });
        expect(messages()[0]).toContain("Socket namespace /room");
        expect(messages()[0]).toContain('"document-patch"');
        expect(messages()[0]).toContain("dropped");
        expect(namespace.received).toEqual([]);

        // Once joined, the room gets every patch; nothing more is reported.
        namespace.finishJoins();
        await socket.deliver(["document-patch", PATCH]);
        expect(namespace.received).toEqual([{ event: "document-patch", payload: PATCH }]);
        expect(log).toHaveBeenCalledTimes(1);
    });

    it("reports form values sent before the join, even before the room seed", async () => {
        const { socket } = await connect();

        await socket.deliver(["set-values", { title: "x" }]);

        expect(messages()).toHaveLength(1);
        expect(messages()[0]).toContain('"set-values"');
    });

    it("does not report what nothing is lost by: a patch before the room seed, an early sync-1 or presence-ping", async () => {
        const { socket, namespace } = await connect();

        // The order a reconnecting client sends in: queued patches, the re-seed, the resync.
        const patchBeforeSeed = socket.deliver(["document-patch", PATCH]);
        const seed = socket.deliver(["document-default", { data: {} }]);
        const resync = socket.deliver(["sync-1", ""]);
        await Promise.all([patchBeforeSeed, seed, resync]);
        await socket.deliver(["presence-ping"]);

        expect(log).not.toHaveBeenCalled();
        expect(namespace.received).toEqual([]);
    });

    it("does not report an event that has its listener, nor one of a socket without a user", async () => {
        const joined = await connect();
        await joined.socket.deliver(["document-default", { data: {} }]);
        joined.namespace.finishJoins();
        await joined.socket.deliver(["document-patch", PATCH]);
        await joined.socket.deliver(["set-values", { title: "x" }]);
        expect(joined.namespace.received.map(({ event }) => event)).toEqual(["document-patch", "set-values"]);

        const anonymous = await connect({ signedIn: false });
        await anonymous.socket.deliver(["set-values", { title: "x" }]);
        expect(anonymous.socket.received("unauthenticated")).toContainEqual(["set-values", { title: "x" }]);

        expect(log).not.toHaveBeenCalled();
    });

    it("reports for each socket on its own", async () => {
        const first = await connect();
        const second = await connect({ server: first.server });

        await first.socket.deliver(["set-values", { title: "x" }]);
        await second.socket.deliver(["set-values", { title: "y" }]);
        await first.socket.deliver(["set-values", { title: "z" }]);

        expect(messages()).toHaveLength(2);
    });

    it("reports a context patch sent while the /context room still joins, and applies the later ones", async () => {
        const mock = new MockServer();
        new ContextsNamespace(mock);
        const user = test.createUser(ContentGenerator.users.user());
        let rolesLoaded: (roles: Role[]) => void = () => undefined;
        jest.spyOn(user, "getRoles").mockReturnValue(new Promise<Role[]>((resolve) => { rolesLoaded = resolve; }));
        const socket = new MockSocket("/context/root");
        socket.User = user;
        socket.handshake.auth.token = `Bearer ${accessToken(user)}`;
        sockets.push(socket);
        await mock.connect(socket);

        try {
            await socket.deliver(["document-default", { _hid: "transfer", data: {}, root: true }]);
            await socket.deliver(["document-patch", PATCH]);
            expect(messages()).toHaveLength(1);
            expect(messages()[0]).toContain("Socket namespace /context/root");
            expect(socket.received("document-init")).toHaveLength(0);

            rolesLoaded([]);
            await new Promise((resolve) => setTimeout(resolve, 0));
            expect(socket.received("document-init")).toHaveLength(1);
            expect(socket.listenerCount("document-patch")).toBe(1);
            await socket.deliver(["document-patch", PATCH]);
            expect(messages()).toHaveLength(1);
        } finally {
            // Leaving deletes the socket's own room and its presence timer — also when an
            // expectation failed, or the timer keeps jest from exiting. The room's disconnect
            // listener exists only once the join finished.
            rolesLoaded([]);
            await new Promise((resolve) => setTimeout(resolve, 0));
            await socket.trigger("disconnect");
        }
    });
});
