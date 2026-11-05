import type { FastifyInstance } from "fastify";
import type { IValues } from "../fields/BaseCollection.js";
import type { IAccount, RolePermission } from "../../../test/restHarness.js";
import type User from "../user/User.js";
import TestSetup from "../../../test/TestSetup.js";
import ContentGenerator from "../../../test/ContentGenerator.js";
import { buildRestApp, createAccount, hidOf, installViaRest, signedInject, useSameRealmStructuredClone } from "../../../test/restHarness.js";
import { MAX_POPULATE_PATHS } from "herp-types";
import ContentResolver, { MAX_POPULATE_LEVEL } from "../../resolvers/ContentResolver.js";
import ContentService from "../content/ContentService.js";
import { populateByLevel } from "../schemas/SchemaUtils.js";
import { viewerOf } from "../permissions/guardedEntities.js";
import { stripSensitive } from "../utils/sensitiveValues.js";
import { MAX_VALUE_DEPTH } from "../utils/valuePaths.js";

/**
 * @file A deep populateLevel cannot carry another user's roles past the read mask. A chain of 36
 * records names each other by `parent`, all authored by the admin. The read mask and the
 * credential walk stop at a depth (MAX_VALUE_DEPTH); a populated record below it used to leave
 * unmasked, so `GET /api/content/deep/node/<head>?populateLevel=33` handed a reader the admin's
 * roles. Now the REST content routes refuse a populateLevel above MAX_POPULATE_LEVEL (400). Apps
 * read content over REST, so they get the 400 too. Only the content reads of server code
 * (workflow nodes) clamp a deeper level to MAX_POPULATE_LEVEL. What a populate still nests deeper
 * than the mask walks is left out of the answer, not passed on unmasked.
 * Populate never places a record deeper than the mask walks (that place keeps its hid), by level
 * and by path, so the highest level keeps everything the level below it shows. The drop below the
 * depth stays as a backstop and takes only a value that holds a record: a record's own value nested
 * 40 deep comes back whole, on a read and on the content bus.
 * The REST content routes take at most MAX_POPULATE_PATHS populate paths (400 beyond), of any
 * length: a reference inside five documents is asked by a path of six parts (the web asks every
 * prefix of an output path, the mcp app the prefixes its field-type filter keeps). populateByPath
 * bounds what the paths place by MAX_VALUE_DEPTH, by MAX_POPULATE_PATHS (a hid is expanded for free
 * once per asked path below it) and, for any other expansion again, by its budgets. The caps are
 * imported, not repeated here.
 */

const BUNDLE = "Bundle.6aeb5733f17ae779de4fc486";
const NODE_ENTITY = "Entity.6aeb573323da9829962cea9e";
const F_TITLE = "Field__string.6aeb5733f558d19491f56bc3";
const F_PARENT = "Field__reference.6aeb5733df2931f65cbe081b";
const F_DATA = "Field__keyValue.6aeba33cdf002de03d4a9156";
/** The mono entity: a record names the next one inside nested documents and lists. */
const MONO_ENTITY = "Entity.6aeba33f743ef3c1cf835b7d";
const M = {
    item: "Field__reference.6aeba33c54ffbe8de15e56ff",
    list: "Field__multiple.6aeba33d14058fe392e18749",
    d: "Field__document.6aeba33dbc2823065e524a8a",
    c: "Field__document.6aeba33db10b465a0e5e3642",
    b: "Field__document.6aeba33db70811fa27dd4db7",
    a: "Field__document.6aeba33e83206b864442309a",
    deep: "Field__document.6aeba33e1d027c96e2a18c8c",
    mc: "Field__document.6aeba33e12888e6c185daf85",
    mb: "Field__document.6aeba33e9bbb6b407c630c04",
    ma: "Field__document.6aeba33ee04abe014f43cf76",
    mid: "Field__document.6aeba33f40798f82d8dc5755",
};
const SYSTEM_FIELDS = {
    createdBy: "Field__reference.6075957b7867c07d94d7c841",
    createdAt: "Field__date.6075958f7f15687dd627c75e",
    updatedBy: "Field__reference.607599f7fab2fd835017bd59",
    updatedAt: "Field__date.60759a42b274fe83b67b6671",
    deleted: "Field__boolean.60758af6c22ee9738dd0898f",
};
const CAP = MAX_POPULATE_LEVEL;
const CHAIN = 36;

describe("a deep populateLevel and the read mask", () => {
    const test = new TestSetup();
    let app: FastifyInstance;
    let admin: IAccount;
    let reader: IAccount;
    let readerUser: User;
    let adminUser: User;
    const chain: Array<string> = [];

    test.addConfiguration({ _hid: BUNDLE, type: "bundle", name: "deep", label: "Deep" });
    test.addConfiguration({ _hid: F_TITLE, type: "field", bundle: BUNDLE, name: "title", label: "Title", fieldType: "string", optional: true });
    test.addConfiguration({ _hid: F_PARENT, type: "field", bundle: BUNDLE, name: "parent", label: "Parent", fieldType: "reference", optional: true, reference: { type: "Content__deep__node" } });
    test.addConfiguration({ _hid: F_DATA, type: "field", bundle: BUNDLE, name: "data", label: "Data", fieldType: "keyValue", optional: true,
        items: { type: "field", bundle: BUNDLE, name: "items", fieldType: "unknown", label: "Value", optional: true } });
    test.addConfiguration({ _hid: NODE_ENTITY, type: "entity", bundle: BUNDLE, name: "node", label: "Node", fields: { ...SYSTEM_FIELDS, title: F_TITLE, parent: F_PARENT, data: F_DATA } });
    const monoField = (hid: string, name: string, fieldType: string, extra: Record<string, unknown>): void =>
        test.addConfiguration({ _hid: hid, type: "field", bundle: BUNDLE, name, label: name, fieldType, optional: true, ...extra });
    monoField(M.item, "item", "reference", { reference: { type: "Content__deep__mono" } });
    monoField(M.list, "list", "multiple", { items: M.item });
    monoField(M.d, "d", "document", { fields: { list: M.list } });
    monoField(M.c, "c", "document", { fields: { d: M.d } });
    monoField(M.b, "b", "document", { fields: { c: M.c } });
    monoField(M.a, "a", "document", { fields: { b: M.b } });
    monoField(M.deep, "deep", "document", { fields: { a: M.a } });
    monoField(M.mc, "mc", "document", { fields: { list: M.list } });
    monoField(M.mb, "mb", "document", { fields: { c: M.mc } });
    monoField(M.ma, "ma", "document", { fields: { b: M.mb } });
    monoField(M.mid, "mid", "document", { fields: { a: M.ma } });
    test.addConfiguration({ _hid: MONO_ENTITY, type: "entity", bundle: BUNDLE, name: "mono", label: "Mono", fields: { ...SYSTEM_FIELDS, title: F_TITLE, deep: M.deep, mid: M.mid } });

    useSameRealmStructuredClone();

    beforeAll(async () => {
        await test.enableMongoAdapter();
        await test.beforeAll();
        ContentResolver.getInstance();
        app = await buildRestApp();
        ({ admin } = await installViaRest(app));
        const permissions: Array<RolePermission> = [
            { label: "nodes", type: "allow", schema: "Content__deep__node", actions: ["read"] },
            { label: "users", type: "allow", schema: "Content__system__users", actions: ["read"] },
            { label: "monos", type: "allow", schema: "Content__deep__mono", actions: ["read"] },
        ];
        const role = await signedInject(app, admin.key, "POST", "/api/content/system/roles", { title: "nodeReader", type: "custom", permissions });
        expect(role.statusCode).toBe(200);
        reader = await createAccount("nodereader", [hidOf(role.json<IValues>()._hid)], admin.hid);
        readerUser = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content__deep__node", ["read"]),
            ContentGenerator.users.permission("Content__system__users", ["read"]),
            ContentGenerator.users.permission("Content__deep__mono", ["read"]),
        ]));
        adminUser = test.createUser(ContentGenerator.users.user());
        let parent: string | undefined;
        for (let index = 0; index < CHAIN; index++) {
            const created = await signedInject(app, admin.key, "POST", "/api/content/deep/node", { title: `n${index}`, ...(parent ? { parent } : {}) });
            expect(created.statusCode).toBe(200);
            parent = hidOf(created.json<IValues>()._hid);
            chain.push(parent);
        }
    });

    afterAll(async () => {
        await app?.close();
        await test.afterAll();
    });

    const head = (): string => chain[chain.length - 1];

    /** The value `steps` times `key` below `value`. */
    const below = (value: unknown, steps: number, key: string = "parent"): unknown => {
        let cursor = value;
        for (let step = 0; step < steps && cursor !== null && typeof cursor === "object"; step += 1) {
            cursor = (cursor as IValues)[key];
        }
        return cursor;
    };

    /** A JSON value nesting `levels` documents by `next`, the leaf `leaf`. */
    const nested = (levels: number, leaf: unknown = "leaf"): unknown => levels === 0 ? leaf : { next: nested(levels - 1, leaf) };

    /** How many levels of `next` a value holds. */
    const levelsOf = (value: unknown): number => {
        let levels = 0;
        for (let cursor = value; cursor !== null && typeof cursor === "object" && "next" in (cursor as IValues); cursor = (cursor as IValues).next) {
            levels += 1;
        }
        return levels;
    };

    /** How many `parent` steps are populated below a record. */
    const parentDepth = (value: unknown): number => {
        let depth = 0;
        let cursor = value;
        while (cursor !== null && typeof cursor === "object" && typeof (cursor as IValues).parent === "object") {
            cursor = (cursor as IValues).parent;
            depth += 1;
        }
        return depth;
    };

    /** The depths at which the admin is placed with its `roles` (another user's roles: the reader may not read them). */
    const adminRolesAt = (value: unknown, depth = 0, found: Array<number> = []): Array<number> => {
        if (Array.isArray(value)) {
            value.forEach((item) => adminRolesAt(item, depth + 1, found));
            return found;
        }
        if (value === null || typeof value !== "object") {
            return found;
        }
        const record = value as IValues;
        if (hidOf(record._hid) === admin.hid && "roles" in record) {
            found.push(depth);
        }
        for (const child of Object.values(record)) {
            adminRolesAt(child, depth + 1, found);
        }
        return found;
    };

    it(`refuses a populateLevel above ${CAP} on the REST content routes`, async () => {
        for (const level of [CAP + 1, 33, 40]) {
            const single = await signedInject(app, reader.key, "GET", `/api/content/deep/node/${head()}?populateLevel=${level}`);
            const list = await signedInject(app, reader.key, "GET", `/api/content/deep/node?populateLevel=${level}&limit=50`);
            expect([level, single.statusCode, list.statusCode]).toEqual([level, 400, 400]);
            expect(single.body).not.toContain(admin.hid);
        }
        const atCap = await signedInject(app, reader.key, "GET", `/api/content/deep/node/${head()}?populateLevel=${CAP}`);
        expect(atCap.statusCode).toBe(200);
        expect(parentDepth(atCap.json<IValues>())).toBe(CAP);
        expect(adminRolesAt(atCap.json<IValues>())).toEqual([]);
    });

    it(`clamps a deeper populateLevel to ${CAP} where server code reads content (a workflow node; apps read over REST and get the 400)`, async () => {
        const resolver = ContentResolver.getInstance();
        const atCap = await resolver.getContentById({ user: readerUser, bundle: "deep", entity: "node", id: head(), populateLevel: CAP });
        for (const level of [33, 40]) {
            const single = await resolver.getContentById({ user: readerUser, bundle: "deep", entity: "node", id: head(), populateLevel: level });
            expect([level, parentDepth(single)]).toEqual([level, CAP]);
            expect(single).toEqual(atCap);

            const listed = await resolver.findContent({ user: readerUser, bundle: "deep", entity: "node", limit: 50, populateLevel: level });
            expect(listed.data).toHaveLength(CHAIN);
            expect(Math.max(...listed.data.map(parentDepth))).toBe(CAP);
        }
    });

    it("places no record deeper than the read mask walks (populateLevel 33 and 40): that place keeps its hid", async () => {
        const stored = await ContentService.getInstance().getByNameAndId({ bundle: "deep", entity: "node", id: head() });
        const roles = await readerUser.getRoles();
        const projection = ContentResolver.getInstance().readerFor({ roles, viewer: viewerOf(readerUser, roles), bundleName: "deep", entity: "node" });
        for (const level of [33, 40]) {
            const populated = await populateByLevel({ maxLevel: level, data: stored });
            expect([level, parentDepth(populated), below(populated, MAX_VALUE_DEPTH + 1)]).toEqual([level, MAX_VALUE_DEPTH, chain[CHAIN - 2 - MAX_VALUE_DEPTH]]);
            expect(Math.max(...adminRolesAt(populated))).toBeLessThanOrEqual(MAX_VALUE_DEPTH);

            // The reader's projection has nothing to drop: the chain stays as deep as it was placed.
            const read = projection.project(populated);
            expect([level, adminRolesAt(read), parentDepth(read), below(read, MAX_VALUE_DEPTH + 1)]).toEqual([level, [], MAX_VALUE_DEPTH, chain[CHAIN - 2 - MAX_VALUE_DEPTH]]);
        }
    });

    it("places no record deeper than the read mask walks by path either (server code, 39 paths deep)", async () => {
        const paths = Array.from({ length: 39 }, (_, index) => Array.from({ length: index + 1 }, () => "parent").join("."));
        for (const user of [readerUser, adminUser]) {
            const read = await ContentResolver.getInstance().getContentById({ user, bundle: "deep", entity: "node", id: head(), populate: paths });
            expect([parentDepth(read), below(read, MAX_VALUE_DEPTH + 1)]).toEqual([MAX_VALUE_DEPTH, chain[CHAIN - 2 - MAX_VALUE_DEPTH]]);
        }
    });

    it("still drops a populated user nested below the depth (a backstop): for a reader, an admin and on the content bus", async () => {
        const stored = await ContentService.getInstance().getByNameAndId({ bundle: "deep", entity: "node", id: head() });
        const populated = await populateByLevel({ maxLevel: 2, data: stored });
        const author = populated.createdBy as IValues;
        expect([hidOf(author._hid), "roles" in author]).toEqual([admin.hid, true]);
        // The user at depth 35: data (1), payload (2), 33 documents below it.
        const grafted: IValues = { ...populated, data: { payload: nested(33, author), plain: nested(40) } };

        const schema = ContentService.getInstance().getContentSchemaByName("deep", "node");
        const views: Array<[string, IValues]> = [["bus", stripSensitive(schema, grafted)]];
        for (const user of [readerUser, adminUser]) {
            const roles = await user.getRoles();
            const projection = ContentResolver.getInstance().readerFor({ roles, viewer: viewerOf(user, roles), bundleName: "deep", entity: "node" });
            views.push([user === adminUser ? "admin" : "reader", projection.project(grafted)]);
        }
        for (const [who, view] of views) {
            const data = view.data as IValues;
            expect([who, JSON.stringify(data.payload ?? null).includes(admin.hid), levelsOf(data.plain)]).toEqual([who, false, 40]);
        }
    });

    it("keeps a record's own value nested 40 deep whole: on a read and a list, for an admin and a reader, and on the content bus", async () => {
        const created = await signedInject(app, admin.key, "POST", "/api/content/deep/node", { title: "deep data", data: { payload: nested(40) } });
        expect(created.statusCode).toBe(200);
        const hid = hidOf(created.json<IValues>()._hid);
        expect(levelsOf((created.json<IValues>().data as IValues).payload)).toBe(40);

        for (const [who, account] of [["admin", admin], ["reader", reader]] as const) {
            const single = await signedInject(app, account.key, "GET", `/api/content/deep/node/${hid}`);
            const list = await signedInject(app, account.key, "GET", "/api/content/deep/node?limit=100");
            const row = list.json<{ data: Array<IValues> }>().data.find((item) => hidOf(item._hid) === hid);
            expect([who, single.statusCode, levelsOf((single.json<IValues>().data as IValues).payload), levelsOf((row?.data as IValues | undefined)?.payload)]).toEqual([who, 200, 40, 40]);
        }
        const stored = (await ContentService.getInstance().getByNameAndId({ bundle: "deep", entity: "node", id: hid })).cloneValues();
        const schema = ContentService.getInstance().getContentSchemaByName("deep", "node");
        expect(levelsOf(((stripSensitive(schema, stored)).data as IValues).payload)).toBe(40);
    });

    it("keeps at populateLevel 5 everything 4 shows, also where a record would sit below the depth", async () => {
        const create = async (payload: Record<string, unknown>): Promise<string> => {
            const created = await signedInject(app, admin.key, "POST", "/api/content/deep/mono", payload);
            expect(created.statusCode).toBe(200);
            return hidOf(created.json<IValues>()._hid);
        };
        const deep = (hid: string) => ({ deep: { a: { b: { c: { d: { list: [hid] } } } } } });
        const mid = (hid: string) => ({ mid: { a: { b: { c: { list: [hid] } } } } });
        // R5 <- R4.deep (level 4) <- R3.mid <- R2.mid <- R1.deep <- root.deep: R5 would sit at depth 33.
        const r5 = await create({ title: "r5" });
        const r4 = await create({ title: "r4", ...deep(r5) });
        const r3 = await create({ title: "r3", ...mid(r4) });
        const r2 = await create({ title: "r2", ...mid(r3) });
        const r1 = await create({ title: "r1", ...deep(r2) });
        const root = await create({ title: "root", ...deep(r1) });
        /** The list in R4 that names R5. */
        const r4List = (answer: IValues): unknown => {
            const step = (value: unknown, path: Array<string>): unknown => path.reduce<unknown>((cursor, key) => (cursor as IValues | undefined)?.[key], value);
            const deepList = ["deep", "a", "b", "c", "d", "list", "0"];
            const midList = ["mid", "a", "b", "c", "list", "0"];
            return step(answer, [...deepList, ...deepList, ...midList, ...midList, "deep", "a", "b", "c", "d", "list"]);
        };
        /** The paths where `smaller` holds a value that `larger` does not hold at the same place. */
        const missingIn = (larger: unknown, smaller: unknown, path = ""): Array<string> => {
            if (Array.isArray(smaller)) {
                return Array.isArray(larger) ? smaller.flatMap((item, index) => missingIn(larger[index], item, `${path}.${index}`)) : [path];
            }
            if (smaller === null || typeof smaller !== "object") {
                return larger === undefined ? [path] : [];
            }
            if (larger === null || typeof larger !== "object") {
                return [path];
            }
            const own = (smaller as IValues)._hid !== undefined && (larger as IValues)._hid !== (smaller as IValues)._hid ? [path] : [];
            return [...own, ...Object.entries(smaller as IValues).flatMap(([key, child]) => key === "_can" ? [] : missingIn((larger as IValues)[key], child, `${path}.${key}`))];
        };

        for (const [who, account] of [["admin", admin], ["reader", reader]] as const) {
            const answers: Record<number, IValues> = {};
            for (const level of [4, 5]) {
                const answer = await signedInject(app, account.key, "GET", `/api/content/deep/mono/${root}?populateLevel=${level}`);
                expect(answer.statusCode).toBe(200);
                answers[level] = answer.json<IValues>();
            }
            expect([who, missingIn(answers[5], answers[4])]).toEqual([who, []]);
            expect([who, r4List(answers[4]), r4List(answers[5])]).toEqual([who, [r5], [r5]]);
        }
    });

    it(`takes populate paths of any length, and at most ${MAX_POPULATE_PATHS} of them, on the REST content routes`, async () => {
        const create = async (payload: Record<string, unknown>): Promise<string> => {
            const created = await signedInject(app, admin.key, "POST", "/api/content/deep/mono", payload);
            expect(created.statusCode).toBe(200);
            return hidOf(created.json<IValues>()._hid);
        };
        const query = (paths: Array<string>): string => paths.map((path) => `populate=${path}`).join("&");
        const item = await create({ title: "item" });
        const root = await create({ title: "root", deep: { a: { b: { c: { d: { list: [item] } } } } } });
        /** The list item five documents deep, as the answer holds it. */
        const itemOf = (answer: unknown): unknown => ["deep", "a", "b", "c", "d", "list", "0"].reduce<unknown>((cursor, key) => (cursor as IValues | undefined)?.[key], answer);

        // One reference inside five documents (six parts), alone and with every prefix (as the mcp app asks).
        for (const paths of [["deep.a.b.c.d.list"], ["deep", "deep.a", "deep.a.b", "deep.a.b.c", "deep.a.b.c.d", "deep.a.b.c.d.list"]]) {
            const single = await signedInject(app, reader.key, "GET", `/api/content/deep/mono/${root}?${query(paths)}`);
            const list = await signedInject(app, reader.key, "GET", `/api/content/deep/mono?limit=100&${query(paths)}`);
            expect([paths.length, single.statusCode, list.statusCode]).toEqual([paths.length, 200, 200]);
            const row = list.json<{ data: Array<IValues> }>().data.find((entry) => hidOf(entry._hid) === root);
            expect([paths.length, hidOf((itemOf(single.json<IValues>()) as IValues)._hid), hidOf((itemOf(row) as IValues | undefined)?._hid)]).toEqual([paths.length, item, item]);
        }

        // More references on a path than MAX_POPULATE_LEVEL: bounded by the depth and the budgets, not refused.
        const parents = Array.from({ length: CAP + 1 }, (_, index) => Array.from({ length: index + 1 }, () => "parent").join("."));
        const deeper = await signedInject(app, reader.key, "GET", `/api/content/deep/node/${head()}?${query(parents)}`);
        expect([deeper.statusCode, parentDepth(deeper.json<IValues>())]).toEqual([200, CAP + 1]);

        for (const [count, status] of [[MAX_POPULATE_PATHS, 200], [MAX_POPULATE_PATHS + 1, 400]] as const) {
            const paths = Array.from({ length: count }, () => "parent");
            const single = await signedInject(app, reader.key, "GET", `/api/content/deep/node/${head()}?${query(paths)}`);
            const list = await signedInject(app, reader.key, "GET", `/api/content/deep/node?limit=5&${query(paths)}`);
            expect([count, single.statusCode, list.statusCode]).toEqual([count, status, status]);
        }
    });
});
