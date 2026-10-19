import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { IWorkflowJobWire, IWorkflowTaskWire, WorkflowJobStatus } from "herp-types";
import { createJobWatcher, type IJobSocket, type IJobWatcherDeps, type IJobWatcherTimers, type JobSocketAuth, type JobWatcherEvent } from "./jobWatcher";

/**
 * @file Tests for jobWatcher with fake sockets and timers: finished outcomes, user-task lookup and
 * retries, waiting reasons, the document patch/resync protocol, reconnect and token caps, and
 * suspend/resume/close/markHandled.
 */

const JOB = "6710aaaabbbbccccddddeeee";

// ── Fakes ──────────────────────────────────────────────────────────────

class FakeSocket implements IJobSocket {
    readonly listeners = new Map<string, Array<(...args: unknown[]) => void>>();
    readonly emitted: Array<[string, ...unknown[]]> = [];
    disconnected = false;
    token: string | undefined;

    constructor(readonly auth: JobSocketAuth) {}

    on(event: string, listener: (...args: unknown[]) => void) {
        this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
        return this;
    }
    emit(event: string, ...args: unknown[]) {
        this.emitted.push([event, ...args]);
        return this;
    }
    disconnect() {
        this.disconnected = true;
        return this;
    }
    /** What the server sends. */
    server(event: string, ...args: unknown[]) {
        for (const listener of this.listeners.get(event) ?? []) listener(...args);
    }
    /** Runs socket.io's handshake: asks the auth callback for the token. */
    async handshake(): Promise<string | undefined> {
        this.auth((data) => {
            this.token = data.token;
        });
        await flush();
        return this.token;
    }
}

async function flush() {
    for (let i = 0; i < 5; i += 1) await new Promise<void>((resolve) => setImmediate(resolve));
}

class FakeTimers implements IJobWatcherTimers {
    now = 0;
    private seq = 0;
    private readonly pending = new Map<number, { at: number; callback: () => void }>();

    setTimeout(callback: () => void, ms: number) {
        this.seq += 1;
        this.pending.set(this.seq, { at: this.now + ms, callback });
        return this.seq;
    }
    clearTimeout(handle: unknown) {
        this.pending.delete(handle as number);
    }
    get size() {
        return this.pending.size;
    }
    /** Moves the clock, running due timers in order and letting promises settle in between. */
    async advance(ms: number) {
        const end = this.now + ms;
        for (;;) {
            let next: [number, { at: number; callback: () => void }] | undefined;
            for (const entry of this.pending) {
                if (entry[1].at <= end && (!next || entry[1].at < next[1].at)) next = entry;
            }
            if (!next) break;
            this.pending.delete(next[0]);
            this.now = next[1].at;
            next[1].callback();
            await flush();
        }
        this.now = end;
        await flush();
    }
}

function task(hid: string, nodeId: string, extra: Partial<IWorkflowTaskWire> = {}): IWorkflowTaskWire {
    return { _hid: hid, title: hid, formSchema: {}, assigneeRole: "Role.1", status: "open", jobId: JOB, nodeId, ...extra };
}

function job(status: WorkflowJobStatus, extra: Partial<IWorkflowJobWire> = {}): IWorkflowJobWire {
    return {
        _id: JOB,
        workflowHid: "Workflow.1",
        workflowName: "W1",
        bundle: "his",
        status,
        nodeRuns: [],
        debug: false,
        createdAt: "2026-10-16T08:00:00.000Z",
        updatedAt: "2026-10-16T08:00:00.000Z",
        ...extra,
    };
}

function suspendedOn(nodeId: string, reason = "userTask", payload?: Record<string, unknown>): IWorkflowJobWire {
    return job("suspended", { waitState: { nodeId, reason, ...(payload ? { payload } : {}) } });
}

class TokenError extends Error {
    constructor(readonly ended: boolean) {
        super(ended ? "ended" : "offline");
    }
}

function setup(overrides: Partial<IJobWatcherDeps> & { tasks?: () => IWorkflowTaskWire[] } = {}) {
    const timers = new FakeTimers();
    const sockets: FakeSocket[] = [];
    const events: JobWatcherEvent[] = [];
    const tokenCalls: Array<{ stale?: string }> = [];
    let tokenSeq = 0;
    let listCalls = 0;
    const watcher = createJobWatcher({
        jobId: JOB,
        connect: (auth) => {
            const socket = new FakeSocket(auth);
            sockets.push(socket);
            return socket;
        },
        getToken: async (options) => {
            tokenCalls.push(options);
            tokenSeq += 1;
            return `tok-${tokenSeq}`;
        },
        isSessionEnded: (error) => error instanceof TokenError && error.ended,
        listOpenTasks: async () => {
            listCalls += 1;
            return overrides.tasks ? overrides.tasks() : [];
        },
        onEvent: (event) => events.push(event),
        timers,
        ...overrides,
    });
    return {
        watcher,
        timers,
        sockets,
        events,
        tokenCalls,
        get listCalls() {
            return listCalls;
        },
        last: () => sockets[sockets.length - 1]!,
    };
}

async function started(overrides: Parameters<typeof setup>[0] = {}) {
    const ctx = setup(overrides);
    ctx.watcher.start();
    await ctx.last().handshake();
    return ctx;
}

async function init(socket: FakeSocket, document: IWorkflowJobWire, version = 1) {
    socket.server("document-init", { version, document });
    await flush();
}

// ── Tests ──────────────────────────────────────────────────────────────

describe("outcomes", () => {
    for (const status of ["done", "failed", "compensated", "cancelled"] as const) {
        it(`${status} emits finished and closes`, async () => {
            const ctx = await started();
            await init(ctx.last(), job(status, status === "failed" ? { error: "Boom" } : {}));
            assert.deepEqual(ctx.events, [{ type: "finished", status, ...(status === "failed" ? { error: "Boom" } : {}) }]);
            assert.ok(ctx.last().disconnected);
            assert.ok(ctx.watcher.isClosed());
            assert.equal(ctx.timers.size, 0);
        });
    }

    it("a finish that arrives as a patch counts too", async () => {
        const ctx = await started();
        await init(ctx.last(), job("running"), 3);
        ctx.last().server("document-patch", { fromVersion: 3, toVersion: 4, operations: [{ op: "replace", path: "/status", value: "done" }], integrityCheck: "x" });
        await flush();
        assert.deepEqual(ctx.events, [{ type: "finished", status: "done" }]);
    });
});

describe("user tasks", () => {
    it("opens the own task matching job and node", async () => {
        const ctx = await started({
            tasks: () => [task("WorkflowTask.other-job", "n1", { jobId: "another" }), task("WorkflowTask.other-node", "n2"), task("WorkflowTask.mine", "n1")],
        });
        await init(ctx.last(), suspendedOn("n1"));
        assert.deepEqual(ctx.events.map((e) => e.type === "task" ? e.task._hid : e.type), ["WorkflowTask.mine"]);
        assert.equal(ctx.watcher.isClosed(), false);
    });

    it("prefers the task hid of a debug job's wait state", async () => {
        const ctx = await started({ tasks: () => [task("WorkflowTask.a", "n1"), task("WorkflowTask.b", "n1")] });
        await init(ctx.last(), suspendedOn("n1", "userTask", { taskHid: "WorkflowTask.b" }));
        assert.deepEqual(ctx.events.map((e) => e.type === "task" ? e.task._hid : e.type), ["WorkflowTask.b"]);
    });

    it("never reopens a handled task and keeps watching quietly", async () => {
        const ctx = await started({ handledTaskHids: ["WorkflowTask.mine"], tasks: () => [task("WorkflowTask.mine", "n1")] });
        await init(ctx.last(), suspendedOn("n1"));
        await ctx.timers.advance(5_000);
        assert.deepEqual(ctx.events, []);
        assert.equal(ctx.watcher.isClosed(), false);
        assert.equal(ctx.listCalls, 1);
    });

    it("does not look up again while the same suspension lasts", async () => {
        const ctx = await started({ tasks: () => [task("WorkflowTask.mine", "n1")] });
        await init(ctx.last(), suspendedOn("n1"));
        ctx.last().server("sync-2", { version: 2, document: suspendedOn("n1") });
        await flush();
        assert.equal(ctx.listCalls, 1);
        assert.equal(ctx.events.length, 1);
    });

    it("the next task of a chain opens after the submit", async () => {
        let open = [task("WorkflowTask.first", "n1")];
        const ctx = await started({ tasks: () => open });
        await init(ctx.last(), suspendedOn("n1"));
        ctx.last().server("sync-2", { version: 2, document: job("running") });
        await flush();
        open = [task("WorkflowTask.second", "n2")];
        ctx.last().server("sync-2", { version: 3, document: suspendedOn("n2") });
        await flush();
        assert.deepEqual(ctx.events.map((e) => e.type === "task" ? e.task._hid : e.type), ["WorkflowTask.first", "WorkflowTask.second"]);
    });

    it("retries the lookup after 300 ms and 1 s for the task race", async () => {
        let calls = 0;
        const ctx = await started({ tasks: () => (++calls >= 3 ? [task("WorkflowTask.late", "n1")] : []) });
        await init(ctx.last(), suspendedOn("n1"));
        assert.equal(calls, 1);
        await ctx.timers.advance(299);
        assert.equal(calls, 1);
        await ctx.timers.advance(1);
        assert.equal(calls, 2);
        await ctx.timers.advance(1_000);
        assert.equal(calls, 3);
        assert.deepEqual(ctx.events.map((e) => e.type === "task" ? e.task._hid : e.type), ["WorkflowTask.late"]);
    });

    it("another role's task gives waiting after the retries", async () => {
        const ctx = await started({ tasks: () => [] });
        await init(ctx.last(), suspendedOn("n1"));
        await ctx.timers.advance(2_000);
        assert.equal(ctx.listCalls, 3);
        assert.deepEqual(ctx.events, [{ type: "waiting", reason: "taskNotFound" }]);
        assert.ok(ctx.last().disconnected);
    });

    it("a failing task list is retried like an empty one", async () => {
        let calls = 0;
        const ctx = await started({
            listOpenTasks: async () => {
                calls += 1;
                if (calls === 1) throw new Error("offline");
                return [task("WorkflowTask.mine", "n1")];
            },
        });
        await init(ctx.last(), suspendedOn("n1"));
        await ctx.timers.advance(300);
        assert.equal(ctx.events[0]?.type, "task");
    });

    it("a finish during the lookup wins", async () => {
        const ctx = await started({ tasks: () => [] });
        await init(ctx.last(), suspendedOn("n1"));
        ctx.last().server("sync-2", { version: 2, document: job("cancelled") });
        await ctx.timers.advance(2_000);
        assert.deepEqual(ctx.events, [{ type: "finished", status: "cancelled" }]);
    });
});

describe("waiting", () => {
    for (const reason of ["delay", "callback", "correlation"]) {
        it(`a ${reason} suspend gives waiting`, async () => {
            const ctx = await started();
            await init(ctx.last(), suspendedOn("n1", reason));
            assert.deepEqual(ctx.events, [{ type: "waiting", reason: "suspended" }]);
            assert.ok(ctx.watcher.isClosed());
        });
    }

    it("running for more than 20 s gives waiting", async () => {
        const ctx = await started();
        await init(ctx.last(), job("pending"));
        ctx.last().server("sync-2", { version: 2, document: job("running") });
        await ctx.timers.advance(19_999);
        assert.deepEqual(ctx.events, []);
        await ctx.timers.advance(1);
        assert.deepEqual(ctx.events, [{ type: "waiting", reason: "slow" }]);
    });

    it("the 20 s start over for each run phase", async () => {
        const ctx = await started({ tasks: () => [task("WorkflowTask.mine", "n1")] });
        await init(ctx.last(), job("running"));
        await ctx.timers.advance(15_000);
        ctx.last().server("sync-2", { version: 2, document: suspendedOn("n1") });
        await flush();
        await ctx.timers.advance(60_000);
        ctx.last().server("sync-2", { version: 3, document: job("running") });
        await ctx.timers.advance(15_000);
        assert.deepEqual(ctx.events.map((e) => e.type), ["task"]);
        await ctx.timers.advance(5_000);
        assert.deepEqual(ctx.events.map((e) => e.type), ["task", "waiting"]);
    });
});

describe("document protocol", () => {
    it("applies patches with matching versions", async () => {
        const ctx = await started({ tasks: () => [task("WorkflowTask.mine", "n1")] });
        await init(ctx.last(), job("running"), 5);
        ctx.last().server("document-patch", {
            fromVersion: 5, toVersion: 6, integrityCheck: "x",
            operations: [{ op: "replace", path: "/status", value: "suspended" }, { op: "add", path: "/waitState", value: { nodeId: "n1", reason: "userTask" } }],
        });
        await flush();
        assert.equal(ctx.events[0]?.type, "task");
        assert.equal(ctx.last().emitted.length, 0);
    });

    it("a version gap triggers one sync-1 until the resync arrives", async () => {
        const ctx = await started();
        await init(ctx.last(), job("running"), 1);
        const gap = { fromVersion: 3, toVersion: 4, operations: [{ op: "replace", path: "/status", value: "done" }], integrityCheck: "x" };
        ctx.last().server("document-patch", gap);
        ctx.last().server("document-patch", { ...gap, fromVersion: 4, toVersion: 5 });
        await flush();
        assert.deepEqual(ctx.last().emitted, [["sync-1", ""]]);
        assert.deepEqual(ctx.events, []);

        ctx.last().server("sync-2", { version: 5, document: job("running") });
        ctx.last().server("document-patch", { ...gap, fromVersion: 7, toVersion: 8 });
        await flush();
        assert.deepEqual(ctx.last().emitted, [["sync-1", ""], ["sync-1", ""]]);
    });

    it("ignores stale patches and resyncs on a patch that does not apply", async () => {
        const ctx = await started();
        await init(ctx.last(), job("running"), 4);
        ctx.last().server("document-patch", { fromVersion: 2, toVersion: 3, operations: [{ op: "replace", path: "/status", value: "done" }], integrityCheck: "x" });
        await flush();
        assert.deepEqual(ctx.last().emitted, []);
        ctx.last().server("document-patch", { fromVersion: 4, toVersion: 5, operations: [{ op: "remove", path: "/nope/deeper" }], integrityCheck: "x" });
        await flush();
        assert.deepEqual(ctx.last().emitted, [["sync-1", ""]]);
        assert.deepEqual(ctx.events, []);
    });

    it("ignores malformed payloads", async () => {
        const ctx = await started();
        ctx.last().server("document-init", { version: "1", document: null });
        ctx.last().server("document-patch", { nope: true });
        await flush();
        assert.deepEqual(ctx.events, []);
    });
});

describe("connection", () => {
    it("connects with the session token", async () => {
        const ctx = setup();
        ctx.watcher.start();
        assert.equal(await ctx.last().handshake(), "tok-1");
        assert.deepEqual(ctx.tokenCalls, [{}]);
    });

    it("unauthenticated before init reconnects with a fresh handshake", async () => {
        const ctx = await started();
        const first = ctx.last();
        first.server("unauthenticated", []);
        await flush();
        assert.ok(first.disconnected);
        assert.equal(ctx.sockets.length, 2);
        assert.equal(await ctx.last().handshake(), "tok-2");
        assert.deepEqual(ctx.tokenCalls[1], { stale: "tok-1" });
        await init(ctx.last(), job("done"));
        assert.deepEqual(ctx.events, [{ type: "finished", status: "done" }]);
    });

    it("unauthenticated after init renews the token on the same socket", async () => {
        const ctx = await started();
        await init(ctx.last(), job("running"));
        ctx.last().server("unauthenticated", []);
        await flush();
        assert.equal(ctx.sockets.length, 1);
        assert.deepEqual(ctx.last().emitted, [["update_token", "tok-2"]]);
        assert.deepEqual(ctx.tokenCalls[1], { stale: "tok-1" });
    });

    it("no init within 8 s: one fresh reconnect, then waiting", async () => {
        const ctx = await started();
        await ctx.timers.advance(7_999);
        assert.equal(ctx.sockets.length, 1);
        await ctx.timers.advance(1);
        assert.equal(ctx.sockets.length, 2);
        assert.ok(ctx.sockets[0]!.disconnected);
        await ctx.last().handshake();
        assert.deepEqual(ctx.tokenCalls[1], { stale: "tok-1" });
        await ctx.timers.advance(8_000);
        assert.equal(ctx.sockets.length, 2);
        assert.deepEqual(ctx.events, [{ type: "waiting", reason: "disconnected" }]);
        assert.ok(ctx.last().disconnected);
    });

    it("a server disconnect before init counts against the same cap", async () => {
        const ctx = await started();
        ctx.last().server("disconnect", "io server disconnect");
        await flush();
        assert.equal(ctx.sockets.length, 2);
        ctx.last().server("connect_error", new Error("refused"));
        await flush();
        assert.equal(ctx.sockets.length, 2);
        assert.deepEqual(ctx.events, [{ type: "waiting", reason: "disconnected" }]);
    });

    it("repeated unauthenticated ends in waiting", async () => {
        const ctx = await started();
        for (let i = 0; i < 5 && !ctx.watcher.isClosed(); i += 1) {
            await ctx.last().handshake();
            ctx.last().server("unauthenticated", []);
            await flush();
        }
        assert.deepEqual(ctx.events, [{ type: "waiting", reason: "disconnected" }]);
        assert.equal(ctx.sockets.length, 3);
    });

    it("after init: at most 2 reconnects, then waiting", async () => {
        const ctx = await started({ tasks: () => [task("WorkflowTask.mine", "n1")] });
        await init(ctx.last(), suspendedOn("n1"));
        for (let round = 0; round < 2; round += 1) {
            ctx.last().server("disconnect", "transport close");
            await flush();
            assert.equal(ctx.sockets.length, 1 + round);
            await ctx.timers.advance(1_000);
            assert.equal(ctx.sockets.length, 2 + round);
            await ctx.last().handshake();
            await init(ctx.last(), suspendedOn("n1"));
        }
        ctx.last().server("disconnect", "transport close");
        await flush();
        assert.deepEqual(ctx.events.map((e) => e.type === "task" ? e.task._hid : e), ["WorkflowTask.mine", { type: "waiting", reason: "disconnected" }]);
        assert.equal(ctx.sockets.length, 3);
    });

    it("ignores events of replaced sockets", async () => {
        const ctx = await started();
        const old = ctx.last();
        old.server("unauthenticated", []);
        await flush();
        old.server("document-init", { version: 1, document: job("done") });
        old.server("disconnect", "io server disconnect");
        await flush();
        assert.deepEqual(ctx.events, []);
        assert.equal(ctx.sockets.length, 2);
    });

    it("a token failure stops with waiting", async () => {
        for (const [ended, reason] of [[true, "sessionEnded"], [false, "offline"]] as const) {
            const ctx = setup({ getToken: async () => { throw new TokenError(ended); } });
            ctx.watcher.start();
            assert.equal(await ctx.last().handshake(), undefined);
            assert.deepEqual(ctx.events, [{ type: "waiting", reason }]);
            assert.ok(ctx.last().disconnected);
        }
    });
});

describe("background", () => {
    it("suspend closes the socket quietly; resume reconnects and finds the open task again", async () => {
        const ctx = await started({ tasks: () => [task("WorkflowTask.mine", "n1")] });
        await init(ctx.last(), suspendedOn("n1"));
        assert.equal(ctx.events.length, 1);

        ctx.watcher.suspend();
        assert.ok(ctx.last().disconnected);
        await ctx.timers.advance(60_000);
        assert.equal(ctx.sockets.length, 1);
        assert.equal(ctx.events.length, 1);

        ctx.watcher.resume();
        assert.equal(ctx.sockets.length, 2);
        await ctx.last().handshake();
        await init(ctx.last(), suspendedOn("n1"));
        await ctx.timers.advance(5_000);
        // The task already on screen is not reported again, and no waiting either.
        assert.equal(ctx.events.length, 1);
        assert.equal(ctx.watcher.isClosed(), false);
    });

    it("a job that moved on while in the background opens its next task", async () => {
        let open = [task("WorkflowTask.first", "n1")];
        const ctx = await started({ tasks: () => open });
        await init(ctx.last(), suspendedOn("n1"));
        ctx.watcher.suspend();
        open = [task("WorkflowTask.second", "n2")];
        ctx.watcher.resume();
        await ctx.last().handshake();
        await init(ctx.last(), suspendedOn("n2"));
        assert.deepEqual(ctx.events.map((e) => e.type === "task" ? e.task._hid : e.type), ["WorkflowTask.first", "WorkflowTask.second"]);
    });

    it("close stops everything without an event", async () => {
        const ctx = await started();
        ctx.watcher.close();
        assert.ok(ctx.last().disconnected);
        await ctx.timers.advance(30_000);
        ctx.watcher.resume();
        assert.equal(ctx.sockets.length, 1);
        assert.deepEqual(ctx.events, []);
    });

    it("markHandled hides a task the shell opened itself", async () => {
        const ctx = await started({ tasks: () => [task("WorkflowTask.mine", "n1")] });
        ctx.watcher.markHandled("WorkflowTask.mine");
        await init(ctx.last(), suspendedOn("n1"));
        assert.deepEqual(ctx.events, []);
    });
});
