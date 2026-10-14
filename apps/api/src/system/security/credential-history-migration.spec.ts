import { jest } from "@jest/globals";
import * as Fs from "node:fs";
import * as Os from "node:os";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import Mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { parseMigrations } from "herp-types/app";
import TestSetup from "../../../test/TestSetup.js";
import scrubCredentialHistory from "../../../migrations/0001__scrub-credential-history.script.js";
import { selectMigrations } from "../apps/configuration/applyAppMigrations.js";
import MongoAdapter from "../../adapters/MongoAdapter.js";
import MongoMigrationAdapter from "../migrations/MongoMigrationAdapter.js";
import MigrationService from "../migrations/MigrationService.js";
import CoreIdentityService from "../coreUpdate/CoreIdentityService.js";
import SystemLogMessageService from "../systemLogMessages/SystemLogMessageService.js";
import EventLogService from "../eventLogs/EventLogService.js";
import { emitContentEvent } from "../eventLogs/emitContentEvent.js";
import { computeFieldChanges } from "../versions/computeFieldChanges.js";
import { eventToContentChange } from "../versions/eventToContentChange.js";
import { buildVersionValues } from "../versions/buildVersionValues.js";
import SecurityReconciliation from "./SecurityReconciliation.js";
import type EventLog from "../eventLogs/EventLog.js";
import type { IMigration } from "herp-types";
import type { ISystemLogMessage } from "../systemLogMessages/SystemLogMessageService.js";

/**
 * Credentials leave no trace in the change history (0.8.6): the content bus carries none, a
 * credential change is recorded as `{ path, redacted: true }`, core migration 0001 redacts what
 * older cores wrote, and the first normal boot of a release redacts once more and reports.
 */

type Db = Mongoose.mongo.Db;

const API_ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const MIGRATIONS = Path.join(API_ROOT, "migrations");
const OLD_HASH = "$2b$10$oldoldoldoldoldoldoldoldoldoldoldoldoldoldoldoldold";
const NEW_HASH = "$2b$10$newnewnewnewnewnewnewnewnewnewnewnewnewnewnewnewnew";
const USER = "Content__system__users.6a0c33d84e5a9e3f1c2b7d10";
const KEY = "Content__system__userApiKeys.6a0c33d84e5a9e3f1c2b7d11";
const DEVICE = "Content__system__userDevicesLoggedIn.6a0c33d84e5a9e3f1c2b7d12";
const ORDER = "Content__shop__orders.6a0c33d84e5a9e3f1c2b7d13";
const AUTHOR = "Content__system__users.6a0c33d84e5a9e3f1c2b7d14";
const WHEN = new Date("2026-09-01T10:00:00.000Z");

interface IVersionDoc {
    parent: string;
    action: string;
    changes: string;
    createdBy: string;
    createdAt: Date;
}

interface ISnapshotDoc {
    parent: string;
    snapshot: string;
    createdBy: string;
    createdAt: Date;
}

function version(parent: string, changes: unknown[]): IVersionDoc {
    return { parent, action: "update", changes: JSON.stringify(changes), createdBy: AUTHOR, createdAt: WHEN };
}

function snapshot(parent: string, values: Record<string, unknown>): ISnapshotDoc {
    return { parent, snapshot: JSON.stringify(values), createdBy: AUTHOR, createdAt: WHEN };
}

async function changesOf(db: Db, parent: string): Promise<unknown[]> {
    const doc = await db.collection<IVersionDoc>("system__versions").findOne({ parent });
    return JSON.parse(doc?.changes ?? "[]") as unknown[];
}

async function snapshotOf(db: Db, parent: string): Promise<Record<string, unknown>> {
    const doc = await db.collection<ISnapshotDoc>("system__versionSnapshots").findOne({ parent });
    return JSON.parse(doc?.snapshot ?? "{}") as Record<string, unknown>;
}

describe("credential history (0.8.6)", () => {
    const test = new TestSetup();
    let server: MongoMemoryServer;
    let client: Mongoose.mongo.MongoClient;
    let main: Db;
    let versions: Db;

    beforeAll(async () => {
        await test.beforeAll();
        server = await MongoMemoryServer.create();
        client = await new Mongoose.mongo.MongoClient(server.getUri()).connect();
        // Two databases, as in production: the version records live in main, the snapshots in
        // the versions store.
        main = client.db("herp-main");
        versions = client.db("herp-versions");
    });

    beforeEach(async () => {
        await test.beforeEach();
    });

    afterEach(async () => {
        await main.dropDatabase();
        await versions.dropDatabase();
        delete process.env.HERP_BOOT_MODE;
        jest.restoreAllMocks();
        await test.afterEach();
    });

    afterAll(async () => {
        await client.close();
        await server.stop();
        await test.afterAll();
    });

    async function seedHistory(): Promise<void> {
        await main.collection<IVersionDoc>("system__versions").insertMany([
            version(USER, [
                { path: "password", before: OLD_HASH, after: NEW_HASH },
                { path: "realName", before: "Ada", after: "Ada Lovelace" },
            ]),
            version(KEY, [{ path: "secret", after: "s3cr3t-s3cr3t" }, { path: "label", before: "a", after: "b" }]),
            version(DEVICE, [{ path: "refreshToken", before: "digest-1", after: "digest-2" }]),
            // Not a credential entity: its fields are left alone, whatever they are called.
            version(ORDER, [{ path: "password", before: "door code 1", after: "door code 2" }]),
        ]);
        await versions.collection<ISnapshotDoc>("system__versionSnapshots").insertMany([
            snapshot(USER, { _hid: USER, username: "ada", password: NEW_HASH }),
            snapshot(KEY, { _hid: KEY, label: "b", secret: "s3cr3t-s3cr3t" }),
            snapshot(ORDER, { _hid: ORDER, password: "door code 2" }),
        ]);
    }

    describe("core migration 0001", () => {
        it("redacts the credential entries across both stores and keeps who and when", async () => {
            await seedHistory();

            const result = await scrubCredentialHistory(main, { versions });

            expect(result).toEqual({ versions: 3, snapshots: 2, snapshotsScanned: true });
            expect(await changesOf(main, USER)).toEqual([
                { path: "password", redacted: true },
                { path: "realName", before: "Ada", after: "Ada Lovelace" },
            ]);
            expect(await changesOf(main, KEY)).toEqual([{ path: "secret", redacted: true }, { path: "label", before: "a", after: "b" }]);
            expect(await changesOf(main, DEVICE)).toEqual([{ path: "refreshToken", redacted: true }]);
            expect(await changesOf(main, ORDER)).toEqual([{ path: "password", before: "door code 1", after: "door code 2" }]);

            expect(await snapshotOf(versions, USER)).toEqual({ _hid: USER, username: "ada" });
            expect(await snapshotOf(versions, KEY)).toEqual({ _hid: KEY, label: "b" });
            expect(await snapshotOf(versions, ORDER)).toEqual({ _hid: ORDER, password: "door code 2" });

            const record = await main.collection<IVersionDoc>("system__versions").findOne({ parent: USER });
            expect(record?.createdBy).toBe(AUTHOR);
            expect(record?.createdAt).toEqual(WHEN);
            const stored = JSON.stringify(await main.collection("system__versions").find().toArray())
                + JSON.stringify(await versions.collection("system__versionSnapshots").find().toArray());
            expect(stored).not.toContain(OLD_HASH);
            expect(stored).not.toContain(NEW_HASH);
            expect(stored).not.toContain("s3cr3t");
        });

        it("is idempotent", async () => {
            await seedHistory();
            await scrubCredentialHistory(main, { versions });
            const first = await main.collection("system__versions").find().toArray();

            const again = await scrubCredentialHistory(main, { versions });

            expect(again).toEqual({ versions: 0, snapshots: 0, snapshotsScanned: true });
            expect(await main.collection("system__versions").find().toArray()).toEqual(first);
        });

        it("still redacts the version records when the versions store is not connected", async () => {
            await seedHistory();

            const result = await scrubCredentialHistory(main, {});

            expect(result).toEqual({ versions: 3, snapshots: 0, snapshotsScanned: false });
            expect(await snapshotOf(versions, USER)).toHaveProperty("password", NEW_HASH);
        });

        it("ships for updates from below 0.8.6 and never for a fresh installation", () => {
            const files = Fs.readdirSync(MIGRATIONS)
                .filter((name) => name.endsWith(".migration.yml"))
                .map((name) => ({ name, content: Fs.readFileSync(Path.join(MIGRATIONS, name), "utf8") }));
            const shipped = parseMigrations(files);
            const scrub = shipped.find((migration) => migration.label === "Redact credentials in the change history");

            expect(scrub).toMatchObject({ bundle: "herp", version: "0.8.6" });
            expect(selectMigrations(shipped, { from: "0.8.5", to: "0.8.6" })).toContain(scrub);
            expect(selectMigrations(shipped, { from: "0.8.6", to: "0.8.7" })).not.toContain(scrub);
            expect(selectMigrations(shipped, { from: undefined, to: "0.8.6" })).toEqual([]);
        });

        it("runs through the databaseScript operation with the versions store as second argument", async () => {
            await seedHistory();
            const adapter = MongoAdapter.getInstance();
            jest.spyOn(adapter, "getNativeDb").mockImplementation(((store?: string) => (store === "versions" ? versions : main)) as typeof adapter.getNativeDb);
            // The executor hands scripts the default connection's database.
            await Mongoose.connect(server.getUri(), { dbName: "herp-main" });
            try {
                await new MongoMigrationAdapter().databaseScript({
                    scriptPath: "./0001__scrub-credential-history.script.ts",
                    _sourcePath: Path.join(MIGRATIONS, "0001__scrub-credential-history.migration.yml"),
                });
            } finally {
                await Mongoose.disconnect();
            }

            expect(await changesOf(main, USER)).toContainEqual({ path: "password", redacted: true });
            expect(await snapshotOf(versions, KEY)).not.toHaveProperty("secret");
        });
    });

    describe("SecurityReconciliation", () => {
        const AUDIT_KEY = "herp:security-audit:v1";
        const applied = new Set<string>();
        let logged: ISystemLogMessage[];
        let running: string;

        /** The installation came from below 0.8.6: applyCoreMigrations recorded migration 0001. */
        function updatedPastHardening(): void {
            const key = SecurityReconciliation.getInstance().hardeningMigrationKey([API_ROOT]);
            expect(key).toMatch(/^AppMigration\.herp\.0\.8\.6\./);
            applied.add(String(key));
        }

        beforeEach(() => {
            applied.clear();
            logged = [];
            running = "0.8.6";
            const adapter = MongoAdapter.getInstance();
            jest.spyOn(adapter, "getNativeDb").mockImplementation(((store?: string) => (store === "versions" ? versions : main)) as typeof adapter.getNativeDb);
            const tracker = MigrationService.getInstance().tracker;
            jest.spyOn(tracker, "isApplied").mockImplementation(async (mid: string) => applied.has(mid));
            jest.spyOn(tracker, "markApplied").mockImplementation(async (migration: IMigration) => {
                applied.add(migration._mid);
            });
            jest.spyOn(CoreIdentityService.getInstance(), "version", "get").mockImplementation(() => running);
            jest.spyOn(SystemLogMessageService.getInstance(), "log").mockImplementation((options) => {
                const entry: ISystemLogMessage = {
                    id: String(logged.length),
                    message: options.message,
                    category: options.category ?? "administration",
                    variant: options.variant,
                    readableOnUi: options.readableOnUi ?? true,
                    details: options.details,
                    source: options.source,
                    timestamp: new Date().toISOString(),
                };
                logged.push(entry);
                return entry;
            });
        });

        async function seedRoles(): Promise<void> {
            const adminRole = new Mongoose.Types.ObjectId();
            await main.collection("system__roles").insertMany([
                { _id: adminRole, title: "Admin", permissions: [{ type: "allow", schema: "Special", fields: ["admin"], actions: ["all"] }] },
                { title: "User", permissions: [{ type: "allow", schema: "Content", actions: ["all"] }] },
                { title: "Office", permissions: [{ type: "allow", schema: "Content__system", actions: ["read"] }] },
                { title: "Importer", permissions: [{ type: "allow", schema: "Special", fields: ["content", "createdFields"], actions: ["create"] }] },
                { title: "Restricted", permissions: [{ type: "disallow", schema: "Content__shop", actions: ["delete"] }] },
                { title: "Viewer", permissions: [{ type: "allow", schema: "Content__shop", actions: ["read"] }] },
                { title: "Operator", permissions: [{ type: "allow", schema: "System", actions: ["all"] }] },
                { title: "Identity", permissions: [{ type: "allow", schema: "System__identity", actions: ["manage"] }] },
            ]);
            await main.collection("system__users").insertMany([
                { username: "root", roles: [adminRole] },
                { username: "gone", roles: [adminRole], deleted: true },
            ]);
        }

        it("on the update past the hardening, re-redacts the history and writes the review once", async () => {
            await seedHistory();
            await seedRoles();
            updatedPastHardening();

            const result = await SecurityReconciliation.getInstance().run({ appRoots: [API_ROOT] });

            expect(result?.key).toBe("herp:security:v1@0.8.6");
            expect(result?.complete).toBe(true);
            expect(result?.scrub).toEqual({ versions: 3, snapshots: 2, snapshotsScanned: true });
            expect(await changesOf(main, USER)).toContainEqual({ path: "password", redacted: true });
            expect(result?.audit).toEqual({
                administratorRoles: [{ title: "Admin", holders: 1 }],
                narrowedSpecialRoles: ["Importer"],
                denyRoles: ["Restricted"],
                identityWriteRoles: ["User"],
                identityManagerRoles: ["Identity"],
                broadSystemGrantRoles: ["Operator"],
                createOnlyCreatedFieldsRoles: ["Importer"],
                secretReaderRoles: ["User", "Office"],
            });
            expect(logged).toHaveLength(1);
            expect(logged[0]).toMatchObject({ category: "administration", variant: "warning" });
            expect(logged[0].details).toContain("Treat existing api keys as exposed");
            // Identity management is explicit: `System: all` is listed for information only.
            expect(logged[0].details).toContain("the Admin role included: Identity.");
            expect(logged[0].details).toContain("grant System__identity: manage explicitly where that is intended: Operator.");
            expect(applied.has("herp:security:v1@0.8.6")).toBe(true);
            expect(applied.has(AUDIT_KEY)).toBe(true);

            // Same version, next boot: nothing runs, nothing is logged.
            await main.collection<IVersionDoc>("system__versions").insertOne(version(USER, [{ path: "password", before: OLD_HASH, after: NEW_HASH }]));
            expect(await SecurityReconciliation.getInstance().run({ appRoots: [API_ROOT] })).toBeUndefined();
            expect(logged).toHaveLength(1);
        });

        it("redacts again on a later release but does not repeat the review", async () => {
            await seedRoles();
            updatedPastHardening();
            await SecurityReconciliation.getInstance().run({ appRoots: [API_ROOT] });
            expect(logged).toHaveLength(1);

            // 0.8.7 boots after 0.8.6: the roles are as they were, the advice no longer holds.
            running = "0.8.7";
            await seedHistory();
            const result = await SecurityReconciliation.getInstance().run({ appRoots: [API_ROOT] });

            expect(result?.key).toBe("herp:security:v1@0.8.7");
            expect(result?.audit).toBeUndefined();
            expect(result?.scrub).toEqual({ versions: 3, snapshots: 2, snapshotsScanned: true });
            expect(logged).toHaveLength(1);
            expect(applied.has("herp:security:v1@0.8.7")).toBe(true);
        });

        it("writes no review on a fresh installation", async () => {
            await seedRoles();

            const result = await SecurityReconciliation.getInstance().run({ appRoots: [API_ROOT] });

            expect(result).toMatchObject({ key: "herp:security:v1@0.8.6", complete: true });
            expect(result?.audit).toBeUndefined();
            expect(logged).toHaveLength(0);
            expect(applied.has(AUDIT_KEY)).toBe(false);
            expect(applied.has("herp:security:v1@0.8.6")).toBe(true);
        });

        it("is skipped on an update candidate", async () => {
            await seedHistory();
            process.env.HERP_BOOT_MODE = "update-candidate";

            expect(await SecurityReconciliation.getInstance().run({ appRoots: [API_ROOT] })).toBeUndefined();

            expect(await changesOf(main, USER)).toContainEqual({ path: "password", before: OLD_HASH, after: NEW_HASH });
            expect(logged).toHaveLength(0);
            expect(applied.size).toBe(0);
        });

        it("retries the redaction while the versions store is unreachable, without repeating the review", async () => {
            await seedHistory();
            updatedPastHardening();
            const adapter = MongoAdapter.getInstance();
            jest.spyOn(adapter, "getNativeDb").mockImplementation(((store?: string) => (store === "versions" ? undefined : main)) as typeof adapter.getNativeDb);

            const result = await SecurityReconciliation.getInstance().run({ appRoots: [API_ROOT] });

            expect(result?.complete).toBe(false);
            expect(applied.has("herp:security:v1@0.8.6")).toBe(false);
            expect(applied.has(AUDIT_KEY)).toBe(true);
            expect(logged).toHaveLength(1);
            expect(logged[0].details).toContain("the versions store was not connected");

            // The next boot redacts again and logs that the snapshots are still due; the review
            // was written already.
            const retry = await SecurityReconciliation.getInstance().run({ appRoots: [API_ROOT] });

            expect(retry).toMatchObject({ complete: false, scrub: { snapshotsScanned: false } });
            expect(retry?.audit).toBeUndefined();
            expect(logged).toHaveLength(2);
            expect(logged[1]).toMatchObject({ category: "administration", variant: "warning" });
            expect(logged[1].message).toContain("the versions store is not connected");
            expect(applied.has("herp:security:v1@0.8.6")).toBe(false);
        });

        it("logs a redaction that cannot run to the system log and leaves it due for the next boot", async () => {
            const withoutMigrations = Fs.mkdtempSync(Path.join(Os.tmpdir(), "herp-security-"));
            try {
                const result = await SecurityReconciliation.getInstance().run({ appRoots: [withoutMigrations] });

                expect(result).toMatchObject({ key: "herp:security:v1@0.8.6", complete: false });
                expect(result?.scrub).toBeUndefined();
                expect(result?.audit).toBeUndefined();
                expect(logged.map((entry) => entry.variant)).toEqual(["error", "warning"]);
                expect(logged[0]).toMatchObject({ category: "administration", source: "server" });
                expect(logged[0].message).toContain("was not found next to the core");
                expect(applied.has("herp:security:v1@0.8.6")).toBe(false);
            } finally {
                Fs.rmSync(withoutMigrations, { recursive: true, force: true });
            }
        });
    });

    describe("content bus and change list", () => {
        it("carries no credential on the bus, only the names of the changed ones", () => {
            const events: EventLog[] = [];
            const listener = (event: EventLog) => {
                events.push(event);
            };
            EventLogService.getInstance().on(["content", "system", "users"], listener);
            const before = { _hid: USER, realName: "Ada", password: OLD_HASH };
            const after = { _hid: USER, realName: "Ada Lovelace", password: NEW_HASH };
            try {
                emitContentEvent({ action: "update", bundle: "system", entity: "users", hid: USER, before, after, actor: AUTHOR });
                emitContentEvent({ action: "update", bundle: "system", entity: "users", hid: USER, before: after, after: { ...after, realName: "A. L." }, actor: AUTHOR });
            } finally {
                EventLogService.getInstance().off(listener);
            }

            expect(events).toHaveLength(2);
            const [changed, unchanged] = events.map((event) => event.values.payload?.data as Record<string, unknown>);
            expect(changed).toMatchObject({ before: { _hid: USER, realName: "Ada" }, after: { _hid: USER, realName: "Ada Lovelace" }, redactedPaths: ["password"] });
            expect(JSON.stringify(events.map((event) => event.values.payload))).not.toContain("$2b$");
            expect(unchanged).not.toHaveProperty("redactedPaths");
            // The writer's own values are not touched.
            expect(before.password).toBe(OLD_HASH);
            expect(after.password).toBe(NEW_HASH);

            // What the Versions module derives from the event holds no credential either.
            const input = eventToContentChange(events[0]);
            expect(input).not.toBeNull();
            expect(JSON.stringify(buildVersionValues(input!, WHEN))).not.toContain("$2b$");
        });

        it("strips the credentials of populated documents and does not name them as the record's own", () => {
            const events: EventLog[] = [];
            const listener = (event: EventLog) => {
                events.push(event);
            };
            EventLogService.getInstance().on(["content"], listener);
            // An order with a populated editor and a picked api key, and a user populated into a user.
            const before = {
                _hid: ORDER,
                title: "Order 1",
                updatedBy: { _hid: USER, username: "ada", password: OLD_HASH },
                picks: [{ _hid: KEY, label: "k", secret: "s3cr3t-s3cr3t" }],
            };
            const after = {
                _hid: ORDER,
                title: "Order 2",
                updatedBy: { _hid: USER, username: "ada", password: NEW_HASH },
                picks: [{ _hid: KEY, label: "k", secret: "s3cr3t-s3cr3t" }],
            };
            const userBefore = { _hid: USER, realName: "Ada", updatedBy: { _hid: AUTHOR, username: "root", password: OLD_HASH } };
            const userAfter = { _hid: USER, realName: "Ada L.", updatedBy: { _hid: AUTHOR, username: "root", password: NEW_HASH } };
            try {
                emitContentEvent({ action: "update", bundle: "shop", entity: "orders", hid: ORDER, before, after, actor: AUTHOR });
                emitContentEvent({ action: "update", bundle: "system", entity: "users", hid: USER, before: userBefore, after: userAfter, actor: AUTHOR });
            } finally {
                EventLogService.getInstance().off(listener);
            }

            expect(events).toHaveLength(2);
            const [order, user] = events.map((event) => event.values.payload?.data as Record<string, unknown>);
            expect(order).toEqual({
                before: { _hid: ORDER, title: "Order 1", updatedBy: { _hid: USER, username: "ada" }, picks: [{ _hid: KEY, label: "k" }] },
                after: { _hid: ORDER, title: "Order 2", updatedBy: { _hid: USER, username: "ada" }, picks: [{ _hid: KEY, label: "k" }] },
                actor: AUTHOR,
                tenant: undefined,
            });
            expect(user).toEqual({
                before: { _hid: USER, realName: "Ada", updatedBy: { _hid: AUTHOR, username: "root" } },
                after: { _hid: USER, realName: "Ada L.", updatedBy: { _hid: AUTHOR, username: "root" } },
                actor: AUTHOR,
                tenant: undefined,
            });
            const payloads = JSON.stringify(events.map((event) => event.values.payload));
            expect(payloads).not.toContain("$2b$");
            expect(payloads).not.toContain("s3cr3t");
            // The writer's own values are not touched.
            expect(before.updatedBy.password).toBe(OLD_HASH);
            expect(after.picks[0].secret).toBe("s3cr3t-s3cr3t");
            expect(userAfter.updatedBy.password).toBe(NEW_HASH);
        });

        it("records a changed credential as a redacted entry", () => {
            const changes = computeFieldChanges(
                { _hid: USER, realName: "Ada" },
                { _hid: USER, realName: "Ada Lovelace" },
                { redactedPaths: ["password"] },
            );

            expect(changes).toEqual([
                { path: "realName", before: "Ada", after: "Ada Lovelace" },
                { path: "password", redacted: true },
            ]);
        });

        it("lets the redacted entry replace a value that slipped through", () => {
            const changes = computeFieldChanges(
                { _hid: USER, password: OLD_HASH },
                { _hid: USER, password: NEW_HASH },
                { redactedPaths: ["password"] },
            );

            expect(changes).toEqual([{ path: "password", redacted: true }]);
        });

        it("keeps a password-only update non-empty", () => {
            expect(computeFieldChanges({ _hid: USER }, { _hid: USER }, { redactedPaths: ["password"] })).toEqual([{ path: "password", redacted: true }]);
            expect(computeFieldChanges({ _hid: USER }, { _hid: USER })).toEqual([]);
        });
    });
});
