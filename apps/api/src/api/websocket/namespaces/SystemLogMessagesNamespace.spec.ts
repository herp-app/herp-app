import { jest } from "@jest/globals";
import type { ISystemLogMessage } from "../../../system/systemLogMessages/SystemLogMessageService.js";
import type User from "../../../system/user/User.js";
import TestSetup from "../../../../test/TestSetup.js";
import ContentGenerator from "../../../../test/ContentGenerator.js";
import { MockServer, MockSocket } from "../../../../test/socketHarness.js";
import SystemLogMessageService from "../../../system/systemLogMessages/SystemLogMessageService.js";
import SystemLogMessagesNamespace from "./SystemLogMessagesNamespace.js";

type LogListener = (log: ISystemLogMessage) => void;

/** Lets the resolver's permission decision settle before the emits are asserted. */
async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 20));
}

const RECENT: ISystemLogMessage = {
    message: "Recent",
    variant: "info",
    source: "server",
    timestamp: new Date().toISOString(),
} as ISystemLogMessage;

const NEW: ISystemLogMessage = {
    message: "New entry",
    variant: "error",
    source: "server",
    timestamp: new Date().toISOString(),
} as ISystemLogMessage;

/**
 * The wiring of the live log socket. Who may read the log SystemLogMessageResolver decides; its
 * spec covers the permission cases.
 */
describe("SystemLogMessagesNamespace: the live log stream", () => {

    const test = new TestSetup();
    let listeners: LogListener[] = [];

    beforeAll(async () => {
        await test.beforeAll();
    });

    beforeEach(async () => {
        await test.beforeEach();
        listeners = [];
        // No log file is read or written: the service's stream is replaced by these stubs.
        jest.spyOn(SystemLogMessageService.getInstance(), "readLogs").mockReturnValue([RECENT]);
        jest.spyOn(SystemLogMessageService.getInstance(), "onLog").mockImplementation((listener: LogListener) => {
            listeners.push(listener);
        });
        jest.spyOn(SystemLogMessageService.getInstance(), "offLog").mockImplementation((listener: LogListener) => {
            listeners = listeners.filter((entry) => entry !== listener);
        });
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    async function connect(user?: User): Promise<MockSocket> {
        const server = new MockServer();
        new SystemLogMessagesNamespace(server);
        const socket = new MockSocket("/system-log-messages");
        socket.User = user;
        await server.connect(socket);
        await settle();
        return socket;
    }

    async function publish(log: ISystemLogMessage): Promise<void> {
        for (const listener of listeners) {
            listener(log);
        }
        await settle();
    }

    it("sends nothing to a socket without a user", async () => {
        const socket = await connect();
        await publish(NEW);

        expect(socket.received("initialLogs")).toHaveLength(0);
        expect(socket.received("log")).toHaveLength(0);
    });

    it("streams the recent and the new entries to a user with System read", async () => {
        const user = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("System", ["read"]),
        ]));
        const socket = await connect(user);
        await publish(NEW);
        await publish({ ...NEW, message: "Second" });

        expect(socket.received("initialLogs")).toHaveLength(1);
        expect(socket.received("log").map((log) => (log as ISystemLogMessage).message)).toEqual(["New entry", "Second"]);
    });

    it("stops streaming after the socket disconnects", async () => {
        const user = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("System", ["read"]),
        ]));
        const socket = await connect(user);
        await socket.trigger("disconnect");
        await publish(NEW);

        expect(listeners).toHaveLength(0);
        expect(socket.received("log")).toHaveLength(0);
    });
});
