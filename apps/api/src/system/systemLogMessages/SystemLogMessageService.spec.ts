import { jest } from '@jest/globals';
import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import SystemLogMessageService from "./SystemLogMessageService.js";
import SystemLogMessageError from "./SystemLogMessageError.js";

/**
 * @file SystemLogMessageService: writes log messages and errors into the log folder it is given and
 * reads them back. Every test works in a temp folder of its own.
 */

describe("SystemLogMessageService", () => {

    let app: SystemLogMessageService;
    let tmpDir: string;

    beforeEach(() => {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "syslog-test-"));
        // Reset singleton for each test
        (SystemLogMessageService as any).instance = undefined;
        app = SystemLogMessageService.getInstance();
        app.init(tmpDir);
    });

    afterEach(() => {
        // A log write may still be on its way and put a file back, so a full directory is retried.
        fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    });

    describe("getInstance", () => {
        it("should return a singleton instance", () => {
            const a = SystemLogMessageService.getInstance();
            const b = SystemLogMessageService.getInstance();
            expect(a).toBe(b);
        });
    });

    describe("init", () => {
        it("should create the log directory if it does not exist", () => {
            const newDir = path.join(tmpDir, "subdir", "logs");
            (SystemLogMessageService as any).instance = undefined;
            const s = SystemLogMessageService.getInstance();
            s.init(newDir);
            expect(fs.existsSync(newDir)).toBe(true);
        });
    });

    describe("log", () => {
        it("should create a log entry and write it to a file", async () => {
            const entry = app.log({
                message: "Test log message",
                variant: "error",
                source: "server",
            });

            expect(entry.id).toBeDefined();
            expect(entry.message).toBe("Test log message");
            expect(entry.variant).toBe("error");
            expect(entry.source).toBe("server");
            expect(entry.category).toBe("administration");
            expect(entry.readableOnUi).toBe(true);
            expect(entry.timestamp).toBeDefined();

            // Verify file was written
            await app.flush();
            const files = fs.readdirSync(tmpDir);
            const serverLog = files.find(f => f.startsWith("server-"));
            expect(serverLog).toBeDefined();

            const content = fs.readFileSync(path.join(tmpDir, serverLog!), "utf-8");
            const parsed = JSON.parse(content.trim());
            expect(parsed.message).toBe("Test log message");
        });

        it("should write client logs to a client log file", async () => {
            app.log({
                message: "Client error",
                variant: "error",
                source: "client",
            });

            await app.flush();
            const files = fs.readdirSync(tmpDir);
            const clientLog = files.find(f => f.startsWith("client-"));
            expect(clientLog).toBeDefined();
        });

        it("should default category to 'administration' and readableOnUi to true", () => {
            const entry = app.log({
                message: "Defaults test",
                variant: "info",
                source: "server",
            });

            expect(entry.category).toBe("administration");
            expect(entry.readableOnUi).toBe(true);
        });

        it("should use custom category and readableOnUi", () => {
            const entry = app.log({
                message: "Custom test",
                variant: "warning",
                source: "server",
                category: "validation",
                readableOnUi: false,
            });

            expect(entry.category).toBe("validation");
            expect(entry.readableOnUi).toBe(false);
        });

        it("should include details when provided", () => {
            const entry = app.log({
                message: "With details",
                variant: "error",
                source: "server",
                details: "stack trace here",
            });

            expect(entry.details).toBe("stack trace here");
        });
    });

    describe("logFromError", () => {
        it("should log from a SystemLogMessageError", () => {
            const error = new SystemLogMessageError({
                message: "Something failed",
                category: "data",
                variant: "error",
                readableOnUi: true,
                details: "Error details",
            });

            const entry = app.logFromError(error);

            expect(entry.message).toBe("Something failed");
            expect(entry.category).toBe("data");
            expect(entry.variant).toBe("error");
            expect(entry.readableOnUi).toBe(true);
            expect(entry.details).toBe("Error details");
            expect(entry.source).toBe("server");
        });

        it("should use the stack trace as details if error has no details", () => {
            const error = new SystemLogMessageError({
                message: "No details",
                category: "administration",
            });

            const entry = app.logFromError(error);
            expect(entry.details).toBeDefined();
            expect(entry.details).toContain("SystemLogMessageError");
        });
    });

    describe("logFromUnknownError", () => {
        it("should log from a standard Error", () => {
            const error = new Error("Unknown failure");
            const entry = app.logFromUnknownError(error);

            expect(entry.message).toBe("Unknown failure");
            expect(entry.variant).toBe("error");
            expect(entry.category).toBe("administration");
            expect(entry.readableOnUi).toBe(false);
            expect(entry.details).toContain("Unknown failure");
        });

        it("should log from a string error", () => {
            const entry = app.logFromUnknownError("string error");

            expect(entry.message).toBe("string error");
            expect(entry.variant).toBe("error");
            expect(entry.details).toBeUndefined();
        });
    });

    describe("readLogs", () => {
        it("should read server logs", async () => {
            app.log({ message: "Server log 1", variant: "info", source: "server" });
            app.log({ message: "Server log 2", variant: "error", source: "server" });
            app.log({ message: "Client log 1", variant: "warning", source: "client" });

            await app.flush();
            const serverLogs = app.readLogs("server");
            expect(serverLogs).toHaveLength(2);
            expect(serverLogs[0].message).toBe("Server log 1");
            expect(serverLogs[1].message).toBe("Server log 2");
        });

        it("should read client logs", async () => {
            app.log({ message: "Server log 1", variant: "info", source: "server" });
            app.log({ message: "Client log 1", variant: "warning", source: "client" });

            await app.flush();
            const clientLogs = app.readLogs("client");
            expect(clientLogs).toHaveLength(1);
            expect(clientLogs[0].message).toBe("Client log 1");
        });

        it("should return empty array if no log file exists", () => {
            const logs = app.readLogs("server");
            expect(logs).toEqual([]);
        });

        it("should limit the number of returned logs", async () => {
            for (let i = 0; i < 10; i++) {
                app.log({ message: `Log ${i}`, variant: "info", source: "server" });
            }

            await app.flush();
            const logs = app.readLogs("server", 3);
            expect(logs).toHaveLength(3);
            expect(logs[0].message).toBe("Log 7");
            expect(logs[2].message).toBe("Log 9");
        });
    });

    describe("listeners", () => {
        it("should notify listeners when a log is created", () => {
            const listener = jest.fn();
            app.onLog(listener);

            app.log({ message: "Listener test", variant: "info", source: "server" });

            expect(listener).toHaveBeenCalledTimes(1);
            expect(listener).toHaveBeenCalledWith(
                expect.objectContaining({ message: "Listener test" })
            );
        });

        it("should remove listener with offLog", () => {
            const listener = jest.fn();
            app.onLog(listener);
            app.offLog(listener);

            app.log({ message: "Should not trigger", variant: "info", source: "server" });

            expect(listener).not.toHaveBeenCalled();
        });

        it("should support multiple listeners", () => {
            const listener1 = jest.fn();
            const listener2 = jest.fn();
            app.onLog(listener1);
            app.onLog(listener2);

            app.log({ message: "Multi listener", variant: "info", source: "server" });

            expect(listener1).toHaveBeenCalledTimes(1);
            expect(listener2).toHaveBeenCalledTimes(1);
        });

        it("should not break logging if a listener throws", () => {
            const badListener = jest.fn(() => { throw new Error("listener error"); });
            const goodListener = jest.fn();
            app.onLog(badListener);
            app.onLog(goodListener);

            app.log({ message: "Resilient", variant: "info", source: "server" });

            expect(badListener).toHaveBeenCalled();
            expect(goodListener).toHaveBeenCalled();
        });
    });
});
