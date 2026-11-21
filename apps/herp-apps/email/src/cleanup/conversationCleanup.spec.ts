import type { IListResponse, IValues, RestApiQueryString } from "herp-types";
import type { ISystemLog } from "../receive/systemLog.js";
import type { ICleanupContentClient } from "./conversationCleanup.js";
import { describe, expect, it } from "@jest/globals";
import { contentTypeOf, hidType, toHid } from "herp-types";
import { currentTenant } from "herp-connect";
import { ConversationCleanup, cleanupDays, cleanupResponse, hasValue, mailsKeep, PAGE } from "./conversationCleanup.js";

/**
 * @file Specs of the task "Clean up old conversations". An old conversation nobody took up is
 * soft-deleted with its mails, in its tenant. Links (on the conversation or on any mail), an
 * assignment, assignees, a category, a mail still being sent, a newer mail, a record that came
 * into herp lately or a mail only herp holds (no place on the mail server) keep it. So does a reply
 * that joins it while the run removes its mails, or between the check and the removal. A mail that
 * moves to another conversation in between is not removed. Each conversation is checked and
 * removed inside `serialize`, in its tenant.
 * The days never reach into the import window. Failing conversations are told in one log entry
 * and the run goes on. A refused permission ends the run with one entry. The status counts
 * tenants, conversations and mails, and the timer runs the cleanup by itself.
 *
 * The specs bring their own in-memory herp. It knows `$eq` and `$lt`, sorts by `createdAt` and
 * pages with `skip` and the core's cap of 500. It removes records the core's way: they get
 * `deleted: true` and are left out of every list.
 */

const DAY = 24 * 60 * 60_000;
const NOW = Date.parse("2026-11-12T08:00:00.000Z");

function daysAgo(days: number): string {
    return new Date(NOW - days * DAY).toISOString();
}

type Options = { tenant?: string | null };

type Condition = { $eq?: unknown; $lt?: unknown };

/** The core's soft-deleting content store, reduced to what the cleanup uses. */
class SoftDeleteHerp {

    public readonly records = new Map<string, { tenant: string; values: IValues }>();
    /** Every list call: entity, tenant and the paging asked for. */
    public readonly lists: Array<{ entity: string; tenant: string; skip: number; limit: number; current?: string }> = [];
    /** Every delete: hid and tenant, in order. */
    public readonly deletes: Array<{ hid: string; tenant: string; current?: string }> = [];
    /** Hids whose delete fails. */
    public readonly failing = new Set<string>();
    /** Hids whose delete herp refuses (403). */
    public readonly refusing = new Set<string>();
    /** Called after each delete, to change the store while a run is under way. */
    public onDelete?: (hid: string) => void;
    /** Called after each list with its entity and filter, to change the store while a run is under way. */
    public onList?: (entity: string, filter: string | undefined) => void;
    private _counter = 0;

    public add(entity: string, values: Record<string, unknown>, tenant = "default"): string {
        const counter = ++this._counter;
        const hid = toHid(contentTypeOf("email", entity), String(counter).padStart(24, "0"));
        // Records came into herp a year ago unless the values say otherwise.
        this.records.set(hid, { tenant, values: { createdAt: new Date(NOW - 365 * DAY + counter).toISOString(), ...values, _hid: hid } });
        return hid;
    }

    /** An old conversation with the mails given, in a tenant. Each mail has a place on the mail server unless the values say otherwise. */
    public thread(values: Record<string, unknown> = {}, mails: Array<Record<string, unknown>> = [{}], tenant = "default"): { thread: string; mails: string[] } {
        const thread = this.add("mailThread", { threadLastDate: daysAgo(120), ...values }, tenant);
        return { thread, mails: mails.map((mail, index) => this.add("mail", this.oldMail(thread, index, mail), tenant)) };
    }

    /** The values of an old mail in a conversation, with a place on the mail server. */
    public oldMail(thread: string, uid: number, values: Record<string, unknown> = {}): Record<string, unknown> {
        return { mailThread: thread, mailDate: daysAgo(120), mailAssignment: "open", mailLinks: [], mailImapKey: `${thread}/INBOX/1700000000/${uid}`, ...values };
    }

    public deleted(hid: string): boolean {
        return this.records.get(hid)?.values.deleted === true;
    }

    private _tenant(options?: Options): string {
        if (options?.tenant === null) return "default";
        return options?.tenant || currentTenant() || "default";
    }

    private static _matches(record: IValues, filter: string | undefined): boolean {
        if (record.deleted === true) return false;
        if (!filter) return true;
        const { fields } = JSON.parse(filter) as { fields?: Record<string, Condition> };
        return Object.entries(fields ?? {}).every(([key, condition]) => {
            if ("$eq" in condition) return record[key] === condition.$eq;
            if ("$lt" in condition) {
                const value = record[key];
                return typeof value === "string" && typeof condition.$lt === "string" && Date.parse(value) < Date.parse(condition.$lt);
            }
            return true;
        });
    }

    public readonly content: ICleanupContentClient = {
        getRaw: async <T extends IValues>(id: string, _query?: RestApiQueryString, options?: Options): Promise<T> => {
            const found = this.records.get(id);
            if (!found || found.tenant !== this._tenant(options)) throw new Error(`404 ${id}`);
            return found.values as T;
        },
        listRaw: async <T extends IValues>(bundle: string, entity: string, params?: RestApiQueryString, options?: Options): Promise<IListResponse<T>> => {
            const tenant = this._tenant(options);
            const skip = Number(params?.skip ?? 0);
            const limit = Math.min(Number(params?.limit ?? 100), 500);
            this.lists.push({ entity, tenant, skip, limit, current: currentTenant() });
            const type = contentTypeOf(bundle, entity);
            const sort = params?.sort ? (JSON.parse(String(params.sort)) as Record<string, number>) : {};
            const all = [...this.records.entries()]
                .filter(([hid, record]) => hidType(hid) === type && record.tenant === tenant && SoftDeleteHerp._matches(record.values, params?.filter as string | undefined))
                .map(([, record]) => record.values)
                .sort((a, b) => (sort.createdAt === 1 ? String(a.createdAt).localeCompare(String(b.createdAt)) : 0));
            this.onList?.(entity, params?.filter as string | undefined);
            return { data: all.slice(skip, skip + limit) as T[], length: all.length };
        },
        deleteRaw: async <T extends IValues>(id: string, options?: Options): Promise<T> => {
            const tenant = this._tenant(options);
            const found = this.records.get(id);
            if (!found || found.tenant !== tenant || found.values.deleted === true) throw new Error(`404 ${id}`);
            if (this.failing.has(id)) throw new Error(`500 ${id}`);
            if (this.refusing.has(id)) throw Object.assign(new Error("Request failed with status code 403"), { response: { status: 403 } });
            found.values = { ...found.values, deleted: true };
            this.deletes.push({ hid: id, tenant, current: currentTenant() });
            this.onDelete?.(id);
            return found.values as T;
        },
    };
}

class RecordingLog implements ISystemLog {
    public readonly errors: Array<{ subject: string; message: string }> = [];
    public error(subject: string, message: string): void {
        this.errors.push({ subject, message });
    }
    public readonly resolvedSubjects: string[] = [];
    public resolved(subject: string): void {
        this.resolvedSubjects.push(subject);
    }
}

/** Waits until the run is no longer under way. */
async function finished(cleanup: ConversationCleanup): Promise<void> {
    const start = Date.now();
    while (cleanup.status().running) {
        if (Date.now() - start > 5000) throw new Error("Timed out waiting for the run");
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
}

type Serialize = <T>(work: () => Promise<T>) => Promise<T>;

function setup(options: { tenants?: string[]; olderThanDays?: number; initialDays?: number; serialize?: Serialize } = {}) {
    const herp = new SoftDeleteHerp();
    const log = new RecordingLog();
    const cleanup = new ConversationCleanup({
        content: herp.content,
        tenants: async () => options.tenants ?? [],
        log,
        olderThanDays: options.olderThanDays,
        initialDays: options.initialDays,
        now: () => NOW,
        serialize: options.serialize,
    });
    return { herp, log, cleanup };
}

async function run(cleanup: ConversationCleanup): Promise<void> {
    cleanup.start();
    await finished(cleanup);
}

describe("ConversationCleanup", () => {

    it("soft-deletes an old conversation nobody took up, its mails first, in its tenant", async () => {
        const { herp, cleanup } = setup({ tenants: ["t1", "t2"] });
        const first = herp.thread({}, [{}, { mailDirection: "out", mailAssignment: "none", mailStatus: "sent" }], "t1");
        const second = herp.thread({}, [{ mailStatus: "failed" }], "t2");

        await run(cleanup);

        for (const hid of [first.thread, ...first.mails, second.thread, ...second.mails]) expect(herp.deleted(hid)).toBe(true);
        // Soft: the records are still there.
        expect(herp.records.get(first.thread)?.values).toMatchObject({ deleted: true, threadLastDate: daysAgo(120) });
        expect(herp.deletes).toEqual([
            { hid: first.mails[0], tenant: "t1", current: "t1" },
            { hid: first.mails[1], tenant: "t1", current: "t1" },
            { hid: first.thread, tenant: "t1", current: "t1" },
            { hid: second.mails[0], tenant: "t2", current: "t2" },
            { hid: second.thread, tenant: "t2", current: "t2" },
        ]);
        expect(cleanup.status()).toMatchObject({
            running: false, olderThanDays: 90, cutoff: daysAgo(90), tenants: 2, found: 2, checked: 2, deletedConversations: 2, deletedMails: 3, failed: 0,
        });
    });

    it("removes an old conversation without any mail, in the default tenant when there are no tenants", async () => {
        const { herp, cleanup } = setup();
        const { thread } = herp.thread({}, []);

        await run(cleanup);

        expect(herp.deleted(thread)).toBe(true);
        expect(cleanup.status()).toMatchObject({ tenants: 1, deletedConversations: 1, deletedMails: 0 });
    });

    it.each([
        ["links on the conversation", { threadLinks: ["Content__crm__customer.6adbdc445f549b792fddbfa1"] }, {}],
        ["an assigned conversation", { threadAssignment: "assigned" }, {}],
        ["assignees", { threadAssignees: ["Content__system__users.6adbdc445f549b792fddbfa1"] }, {}],
        ["a category", { threadCategory: "Vocabulary.6adbdc445f549b792fddbfa1" }, {}],
        ["links on a mail", {}, { mailLinks: ["Content__crm__customer.6adbdc445f549b792fddbfa1"] }],
        ["an assigned mail", {}, { mailAssignment: "assigned" }],
        ["a mail still being sent", {}, { mailStatus: "sending" }],
        ["a mail newer than the cutoff", {}, { mailDate: daysAgo(5) }],
        ["an old mail that came into herp lately", {}, { createdAt: daysAgo(5) }],
        ["a sent mail only herp holds (no copy on the mail server)", {}, { mailImapKey: undefined, mailDirection: "out", mailAssignment: "none", mailStatus: "sent" }],
        ["a send that failed (it never reached a server)", {}, { mailImapKey: undefined, mailDirection: "out", mailAssignment: "none", mailStatus: "failed" }],
    ])("keeps an old conversation with %s", async (_name, thread, mail) => {
        const { herp, cleanup } = setup();
        const kept = herp.thread(thread, [{}, mail]);

        await run(cleanup);

        expect(herp.deletes).toEqual([]);
        for (const hid of [kept.thread, ...kept.mails]) expect(herp.deleted(hid)).toBe(false);
        expect(cleanup.status()).toMatchObject({ found: 1, checked: 1, deletedConversations: 0, deletedMails: 0, failed: 0 });
    });

    it("keeps a conversation newer than the cutoff, and one without a last date", async () => {
        const { herp, cleanup } = setup();
        const recent = herp.thread({ threadLastDate: daysAgo(89) });
        const undated = herp.thread({ threadLastDate: undefined });

        await run(cleanup);

        expect(herp.deletes).toEqual([]);
        expect(herp.deleted(recent.thread) || herp.deleted(undated.thread)).toBe(false);
        expect(cleanup.status()).toMatchObject({ found: 0, checked: 0 });
    });

    it("keeps an old conversation that came into herp lately", async () => {
        const { herp, cleanup } = setup();
        // A mail moved from an archive folder today: its header date is old, the records are new.
        const moved = herp.thread({ createdAt: daysAgo(0) }, [{ createdAt: daysAgo(0) }]);

        await run(cleanup);

        expect(herp.deletes).toEqual([]);
        expect(herp.deleted(moved.thread)).toBe(false);
        expect(cleanup.status()).toMatchObject({ found: 0, checked: 0 });
    });

    it("keeps the conversation when a reply joins it while its mails are removed", async () => {
        const { herp, cleanup } = setup();
        const old = herp.thread();
        let reply: string | undefined;
        herp.onDelete = (hid) => {
            if (hid === old.mails[0] && !reply) reply = herp.add("mail", { mailThread: old.thread, mailDate: daysAgo(0), createdAt: daysAgo(0), mailAssignment: "open" });
        };

        await run(cleanup);

        expect(herp.deleted(old.mails[0] ?? "")).toBe(true);
        expect(herp.deleted(old.thread)).toBe(false);
        expect(herp.deleted(reply ?? "")).toBe(false);
        expect(cleanup.status()).toMatchObject({ found: 1, checked: 1, deletedConversations: 0, deletedMails: 1, failed: 0 });
    });

    it("names a mail without a place on the mail server as the reason to keep", () => {
        const cutoff = daysAgo(90);
        const onServer: IValues = { _hid: "Content__email__mail.6af58169028d11514ae6b23c", mailImapKey: "mailbox/Sent/1/7", mailDate: daysAgo(120), createdAt: daysAgo(120) };
        const onlyInHerp: IValues = { _hid: "Content__email__mail.6af58169f5361b0216923630", mailImapKey: "", mailDate: daysAgo(120), createdAt: daysAgo(120) };
        expect(mailsKeep([onServer, onlyInHerp], cutoff)).toBe("onlyInHerp");
        expect(mailsKeep([onServer], cutoff)).toBeUndefined();
    });

    it("does not remove a mail that moved to another conversation between the check and the removal", async () => {
        const { herp, cleanup } = setup();
        const old = herp.thread({}, [{}, {}]);
        // A conversation of today: the run does not look at it.
        const other = herp.add("mailThread", { threadLastDate: daysAgo(0), createdAt: daysAgo(0) });
        let moved = false;
        herp.onList = (entity, filter) => {
            if (moved || entity !== "mail" || !filter?.includes(old.thread)) return;
            moved = true;
            // A fold of the stores: the first mail goes over into the other conversation.
            const mail = herp.records.get(old.mails[0] ?? "");
            if (mail) mail.values = { ...mail.values, mailThread: other };
        };

        await run(cleanup);

        expect(herp.deleted(old.mails[0] ?? "")).toBe(false);
        expect(herp.records.get(old.mails[0] ?? "")?.values.mailThread).toBe(other);
        expect(herp.deleted(other)).toBe(false);
        expect(herp.deleted(old.mails[1] ?? "")).toBe(true);
        expect(herp.deleted(old.thread)).toBe(true);
        expect(cleanup.status()).toMatchObject({ found: 1, checked: 1, deletedConversations: 1, deletedMails: 1, failed: 0 });
    });

    it("keeps the conversation and removes nothing when a reply joined it between the check and the removal", async () => {
        const { herp, cleanup } = setup();
        const old = herp.thread({}, [{}, {}]);
        let reply: string | undefined;
        herp.onList = (entity, filter) => {
            if (reply || entity !== "mail" || !filter?.includes(old.thread)) return;
            // An old mail with a place on the server: only the fact that it joined keeps the conversation.
            reply = herp.add("mail", herp.oldMail(old.thread, 9));
        };

        await run(cleanup);

        expect(herp.deletes).toEqual([]);
        for (const hid of [old.thread, ...old.mails, reply ?? ""]) expect(herp.deleted(hid)).toBe(false);
        expect(cleanup.status()).toMatchObject({ found: 1, checked: 1, deletedConversations: 0, deletedMails: 0, failed: 0 });
    });

    it("checks and removes each conversation inside serialize, in the conversation's tenant", async () => {
        const calls: Array<string | undefined> = [];
        let inside = false;
        const serialize: Serialize = async <T>(work: () => Promise<T>): Promise<T> => {
            calls.push(currentTenant());
            inside = true;
            try {
                return await work();
            } finally {
                inside = false;
            }
        };
        const { herp, cleanup } = setup({ tenants: ["t1", "t2"], serialize });
        const first = herp.thread({}, [{}], "t1");
        const second = herp.thread({}, [{}], "t2");
        const outside: string[] = [];
        herp.onDelete = (hid) => {
            if (!inside) outside.push(hid);
        };

        await run(cleanup);

        expect(calls).toEqual(["t1", "t2"]);
        expect(herp.deletes).toHaveLength(4);
        expect(outside).toEqual([]);
        expect(herp.deleted(first.thread) && herp.deleted(second.thread)).toBe(true);
    });

    it("treats empty rows and empty values as empty, and missing fields as well", async () => {
        const { herp, cleanup } = setup();
        const empty = herp.thread({ threadLinks: [], threadAssignment: "open", threadAssignees: [null], threadCategory: "" }, [{ mailLinks: [null, ""] }]);

        await run(cleanup);

        expect(herp.deleted(empty.thread)).toBe(true);
        expect(hasValue({ _hid: "x" })).toBe(true);
        expect(hasValue({})).toBe(false);
        expect(hasValue(0)).toBe(true);
    });

    it("uses the days of the setting", async () => {
        const { herp, cleanup } = setup({ olderThanDays: 200 });
        const younger = herp.thread({ threadLastDate: daysAgo(150) }, [{ mailDate: daysAgo(150) }]);
        const older = herp.thread({ threadLastDate: daysAgo(250) }, [{ mailDate: daysAgo(250) }]);

        await run(cleanup);

        expect(herp.deleted(younger.thread)).toBe(false);
        expect(herp.deleted(older.thread)).toBe(true);
        expect(cleanup.status()).toMatchObject({ olderThanDays: 200, cutoff: daysAgo(200) });
    });

    it("never reaches into the import window, and tells it once", async () => {
        expect(cleanupDays(undefined, undefined)).toEqual({ days: 90, clamped: false });
        expect(cleanupDays(10, 30)).toEqual({ days: 31, clamped: true });
        expect(cleanupDays(31, 30)).toEqual({ days: 31, clamped: false });
        expect(cleanupDays(0, 0)).toEqual({ days: 1, clamped: true });
        expect(cleanupDays(Number.NaN, 30)).toEqual({ days: 90, clamped: false });

        const { herp, log, cleanup } = setup({ olderThanDays: 7, initialDays: 30 });
        const inWindow = herp.thread({ threadLastDate: daysAgo(20) }, [{ mailDate: daysAgo(20) }]);
        const outside = herp.thread({ threadLastDate: daysAgo(40) }, [{ mailDate: daysAgo(40) }]);

        await run(cleanup);
        await run(cleanup);

        expect(cleanup.olderThanDays).toBe(31);
        expect(herp.deleted(inWindow.thread)).toBe(false);
        expect(herp.deleted(outside.thread)).toBe(true);
        expect(log.errors.filter((entry) => entry.subject === "cleanup:olderThanDays")).toHaveLength(1);
        expect(log.errors[0]?.message).toContain("31 days");
    });

    it("logs a conversation that fails and goes on with the next", async () => {
        const { herp, log, cleanup } = setup();
        const broken = herp.thread();
        const fine = herp.thread();
        herp.failing.add(broken.mails[0] ?? "");

        await run(cleanup);

        expect(herp.deleted(broken.thread)).toBe(false);
        expect(herp.deleted(fine.thread)).toBe(true);
        expect(log.errors).toEqual([{ subject: "cleanup:failed", message: expect.stringContaining(broken.thread) }]);
        expect(log.errors[0]?.message).toContain(`500 ${broken.mails[0]}`);
        expect(cleanup.status()).toMatchObject({ found: 2, checked: 2, deletedConversations: 1, deletedMails: 1, failed: 1 });
    });

    it("tells many failing conversations in one log entry, and clears it after a clean run", async () => {
        const { herp, log, cleanup } = setup();
        const broken = Array.from({ length: 7 }, () => herp.thread());
        for (const item of broken) herp.failing.add(item.mails[0] ?? "");

        await run(cleanup);

        expect(log.errors).toHaveLength(1);
        expect(log.errors[0]).toMatchObject({ subject: "cleanup:failed", message: expect.stringContaining("7 old conversations") });
        expect(log.errors[0]?.message).toContain("and 2 more");
        expect(cleanup.status()).toMatchObject({ found: 7, checked: 7, failed: 7 });

        herp.failing.clear();
        await run(cleanup);

        expect(log.errors).toHaveLength(1);
        expect(log.resolvedSubjects).toEqual(expect.arrayContaining(["cleanup:failed", "cleanup", "cleanup:refused"]));
        expect(cleanup.status()).toMatchObject({ deletedConversations: 7, failed: 0 });
    });

    it("ends the run on a refused delete and tells the missing permission once", async () => {
        const { herp, log, cleanup } = setup();
        const first = herp.thread();
        const second = herp.thread();
        herp.refusing.add(first.mails[0] ?? "");
        herp.refusing.add(second.mails[0] ?? "");

        await run(cleanup);

        expect(herp.deletes).toEqual([]);
        expect(log.errors).toEqual([{ subject: "cleanup:refused", message: expect.stringContaining("delete on Content__email__mail") }]);
        expect(log.resolvedSubjects).not.toContain("cleanup:refused");
        expect(cleanup.status()).toMatchObject({ running: false, found: 2, checked: 1, failed: 1, error: expect.stringContaining("403") });
    });

    it("reads every page of old conversations, in pages of at most 500", async () => {
        const { herp, cleanup } = setup();
        for (let index = 0; index < PAGE + 20; index++) herp.add("mailThread", { threadLastDate: daysAgo(120) });

        await run(cleanup);

        const threadLists = herp.lists.filter((list) => list.entity === "mailThread");
        expect(threadLists.map((list) => [list.skip, list.limit])).toEqual([[0, 500], [500, 500]]);
        expect(herp.lists.every((list) => list.limit <= 500)).toBe(true);
        expect(cleanup.status()).toMatchObject({ found: PAGE + 20, checked: PAGE + 20, deletedConversations: PAGE + 20, failed: 0 });
        expect([...herp.records.values()].every((record) => record.values.deleted === true)).toBe(true);
    });

    it("answers the task with the share checked, and starts nothing while a run is under way", async () => {
        expect(cleanupResponse({ running: true, olderThanDays: 90, tenants: 1, found: 4, checked: 1, deletedConversations: 1, deletedMails: 2, failed: 0 }))
            .toMatchObject({ done: false, percentage: 25 });
        expect(cleanupResponse({ running: false, olderThanDays: 90, tenants: 1, found: 4, checked: 4, deletedConversations: 1, deletedMails: 2, failed: 0 }))
            .toEqual({ done: true, data: expect.objectContaining({ checked: 4 }) });

        const { herp, cleanup } = setup();
        herp.thread();
        const first = cleanup.start();
        const second = cleanup.start();
        expect(first.running).toBe(true);
        expect(second.startedAt).toBe(first.startedAt);
        await finished(cleanup);
        expect(cleanup.status()).toMatchObject({ deletedConversations: 1 });
    });

    it("runs by itself on the timer until it is stopped", async () => {
        const { herp, cleanup } = setup();
        const { thread } = herp.thread();

        cleanup.schedule(1, 60_000);
        const start = Date.now();
        while (!herp.deleted(thread)) {
            if (Date.now() - start > 2000) throw new Error("The timer did not run the cleanup");
            await new Promise((resolve) => setTimeout(resolve, 5));
        }
        await cleanup.stop();

        expect(cleanup.status()).toMatchObject({ running: false, deletedConversations: 1 });
        // Stopped: neither a start by hand nor a timer runs again.
        const again = herp.thread();
        cleanup.start();
        await finished(cleanup);
        expect(herp.deleted(again.thread)).toBe(false);
    });
});
