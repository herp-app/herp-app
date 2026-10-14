import { jest } from "@jest/globals";
import type { ISystemLogMessage } from "../system/systemLogMessages/SystemLogMessageService.js";
import type User from "../system/user/User.js";
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import SystemLogMessageService from "../system/systemLogMessages/SystemLogMessageService.js";
import PermissionError from "../system/permissions/PermissionError.js";
import SystemLogMessageResolver from "./SystemLogMessageResolver.js";

type LogListener = (log: ISystemLogMessage) => void;

const OLDER: ISystemLogMessage = {
    message: "Older",
    variant: "info",
    source: "client",
    timestamp: new Date(Date.now() - 60_000).toISOString(),
} as ISystemLogMessage;

const RECENT: ISystemLogMessage = {
    message: "Recent",
    variant: "info",
    source: "server",
    timestamp: new Date().toISOString(),
} as ISystemLogMessage;

/** Lets a delivery that waits for the user's roles settle. */
async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 20));
}

describe("SystemLogMessageResolver: reading the server log is administration", () => {

    const test = new TestSetup();
    let listeners: LogListener[] = [];

    beforeAll(async () => {
        await test.beforeAll();
    });

    beforeEach(async () => {
        await test.beforeEach();
        listeners = [];
        // No log file is read or written: the service's reader and stream are replaced by these stubs.
        jest.spyOn(SystemLogMessageService.getInstance(), "readLogs").mockImplementation((source) => source === "client" ? [OLDER] : [RECENT]);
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

    const reader = () => test.createUser(ContentGenerator.users.user([
        ContentGenerator.users.permission("System", ["read"]),
    ]));

    const stranger = () => test.createUser(ContentGenerator.users.user([
        ContentGenerator.users.permission("Content", ["all"]),
    ]));

    describe("readLogs", () => {

        it("refuses a user without the System read permission", async () => {
            await expect(SystemLogMessageResolver.getInstance().readLogs(stranger(), "server", 6)).rejects.toBeInstanceOf(PermissionError);
            expect(SystemLogMessageService.getInstance().readLogs).not.toHaveBeenCalled();
        });

        it("hands the log to a user holding System read as a list response", async () => {
            await expect(SystemLogMessageResolver.getInstance().readLogs(reader(), "server", 6)).resolves.toEqual({ data: [RECENT], length: 1 });
            expect(SystemLogMessageService.getInstance().readLogs).toHaveBeenCalledWith("server", 6);
        });
    });

    describe("canRead", () => {

        it("never lets a missing user read", async () => {
            await expect(SystemLogMessageResolver.getInstance().canRead(undefined)).resolves.toBe(false);
        });

        it("lets a user read who holds System read, and no one else", async () => {
            await expect(SystemLogMessageResolver.getInstance().canRead(reader())).resolves.toBe(true);
            await expect(SystemLogMessageResolver.getInstance().canRead(stranger())).resolves.toBe(false);
        });

        it("answers false while the roles cannot be loaded and asks again next time", async () => {
            const user = reader();
            jest.spyOn(user, "getRoles").mockRejectedValueOnce(new Error("database unavailable"));

            await expect(SystemLogMessageResolver.getInstance().canRead(user)).resolves.toBe(false);
            await expect(SystemLogMessageResolver.getInstance().canRead(user)).resolves.toBe(true);
        });
    });

    describe("readRecentLogs", () => {

        it("merges the server and the client log, oldest first", async () => {
            await expect(SystemLogMessageResolver.getInstance().readRecentLogs(reader(), 100)).resolves.toEqual([OLDER, RECENT]);
            expect(SystemLogMessageService.getInstance().readLogs).toHaveBeenCalledWith("server", 100);
            expect(SystemLogMessageService.getInstance().readLogs).toHaveBeenCalledWith("client", 100);
        });

        it("refuses a missing user and a user without the System read permission", async () => {
            await expect(SystemLogMessageResolver.getInstance().readRecentLogs(undefined)).rejects.toBeInstanceOf(PermissionError);
            await expect(SystemLogMessageResolver.getInstance().readRecentLogs(stranger())).rejects.toBeInstanceOf(PermissionError);
            expect(SystemLogMessageService.getInstance().readLogs).not.toHaveBeenCalled();
        });
    });

    describe("subscribe", () => {

        it("hands new entries to a reader only, from the moment the user is known", async () => {
            let user: User | undefined;
            const received: ISystemLogMessage[] = [];
            SystemLogMessageResolver.getInstance().subscribe(() => user, (log) => received.push(log));

            listeners.forEach((listener) => listener({ ...RECENT, message: "Before sign-in" }));
            await settle();
            user = stranger();
            listeners.forEach((listener) => listener({ ...RECENT, message: "To a stranger" }));
            await settle();
            user = reader();
            listeners.forEach((listener) => listener({ ...RECENT, message: "To a reader" }));
            await settle();

            expect(received.map((log) => log.message)).toEqual(["To a reader"]);
        });

        it("stops handing entries on after unsubscribing", async () => {
            const user = reader();
            const received: ISystemLogMessage[] = [];
            const unsubscribe = SystemLogMessageResolver.getInstance().subscribe(() => user, (log) => received.push(log));

            unsubscribe();

            expect(listeners).toHaveLength(0);
            expect(received).toHaveLength(0);
        });
    });

    it("writes an entry a client reports to the client log, kept off the UI", () => {
        const log = jest.spyOn(SystemLogMessageService.getInstance(), "log").mockImplementation((options) => ({ ...RECENT, ...options }) as ISystemLogMessage);

        SystemLogMessageResolver.getInstance().logClientEntry({ message: "Render failed", variant: "error" });

        expect(log).toHaveBeenCalledWith(expect.objectContaining({ message: "Render failed", variant: "error", source: "client", readableOnUi: false }));
    });
});
