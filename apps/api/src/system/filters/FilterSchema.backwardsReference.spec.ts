import { jest } from "@jest/globals";
import Mongoose from "mongoose";
import { Query } from "mingo";
import TestSetup from "../../../test/TestSetup.js";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import ContentService from "../content/ContentService.js";
import ContentGenerator from "../../../test/ContentGenerator.js";
import ContentResolver from "../../resolvers/ContentResolver.js";
import FilterService from "./FilterService.js";
import type { IFilter } from "./Filter.js";
import type User from "../user/User.js";
import type { IValues } from "../fields/BaseCollection.js";

/**
 * @file Filtering, counting and reading a multiple-of-referenceBackwards field (addresses by the
 * customers that reference them) against an in-memory MongoDB: `$in` without phantom marker
 * conditions, `$exists` as "has / has no referencing record" (also under `$not`, `$or`, `$and`),
 * a `$not` holding `$exists` next to `$in` negating both together, a backwards `$in` inside `$or`,
 * soft-deleted referencing records left out, find / count / hid-only reads agreeing, the tenant
 * scope, the mingo-backed in-memory evaluation of the same built filter, paging next to the
 * lookups (cut after a condition on a backwards list, before the lookups otherwise), and the
 * `reference.sort` order of the looked-up records.
 */
describe("FilterSchema — multiple of referenceBackwards", () => {
    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: "repro" });
    const REF_FIELD_HID = "Field__reference.657b2407a7c3fb2008e1c21c";
    const BACK_FIELD_HID = "Field__referenceBackwards.657ae104c395b5ba722ac695";
    const TENANT = "Content__system__tenants.5e46457051e6aab371ec6661";
    const OTHER_TENANT = "Content__system__tenants.5e46457051e6aab371ec6662";

    /** A multiple of the backwards field that lists the `<referencing>` records pointing here. */
    const backwardsList = (name: string, referencing: string, reference: Record<string, unknown> = {}) => ({
        ...ConfigurationGenerator.fields.fieldMultiple(ConfigurationGenerator.fields.fieldString()),
        items: {
            type: "field",
            fieldType: "referenceBackwards",
            bundle: bundle._hid.toString(),
            name,
            label: "Customer",
            reference: {
                type: referencing,
                field: "Field__reference.657b2407a7c3fb2008e1c2ff",
                fieldKey: "addresses",
                multiple: true,
                ...reference,
            },
        },
        optional: true,
    });

    /** A multiple of forward references to `<target>` — the field the backwards lists look up. */
    const forwardList = (name: string, target: string) => ({
        ...ConfigurationGenerator.fields.fieldMultiple(ConfigurationGenerator.fields.fieldString()),
        items: {
            ...ConfigurationGenerator.fields.fieldReference({ type: target }),
            name,
            label: "Address",
        },
        optional: true,
    });

    beforeAll(async () => {
        test.addConfiguration(bundle);
        test.addConfiguration({
            ...ConfigurationGenerator.fields.fieldReference({ type: "Content__repro__addresses" }),
            _hid: REF_FIELD_HID,
            bundle: bundle._hid.toString(),
            name: "customerAddressRef",
            label: "Address",
        });
        test.addConfiguration({
            _hid: BACK_FIELD_HID,
            type: "field",
            fieldType: "referenceBackwards",
            bundle: bundle._hid.toString(),
            name: "addressCustomerBack",
            label: "Customer",
            reference: {
                type: "Content__repro__customers",
                field: REF_FIELD_HID,
                fieldKey: "addresses",
                multiple: true,
            },
        });
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "customers",
            fields: {
                name: ConfigurationGenerator.fields.fieldString(),
                addresses: {
                    ...ConfigurationGenerator.fields.fieldMultiple(ConfigurationGenerator.fields.fieldString()),
                    items: REF_FIELD_HID,
                    optional: true,
                },
            },
        });
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "addresses",
            fields: {
                name: ConfigurationGenerator.fields.fieldString(),
                customers: {
                    ...ConfigurationGenerator.fields.fieldMultiple(ConfigurationGenerator.fields.fieldString()),
                    items: BACK_FIELD_HID,
                    optional: true,
                },
            },
        });
        // Inline-def twin pair for the DB ROUNDTRIP tests: the test boot
        // does not register Mongo models for entities whose fields are
        // standalone by-ref configs (schemas do — the filter-build test
        // covers that shape).
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "customers2",
            fields: {
                name: ConfigurationGenerator.fields.fieldString(),
                addresses: forwardList("customerAddressRef2", "Content__repro__addresses2"),
            },
        });
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "addresses2",
            fields: {
                name: ConfigurationGenerator.fields.fieldString(),
                customers: backwardsList("addressCustomerBack2", "Content__repro__customers2"),
                customersByName: backwardsList("addressCustomerBackAsc", "Content__repro__customers2", { sort: { name: 1 } }),
                customersByNameDesc: backwardsList("addressCustomerBackDesc", "Content__repro__customers2", { sort: { name: -1 } }),
            },
        });
        // Tenant-scoped pair: the tenant scope of the list stays in force next to `$exists`.
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "customers3",
            disableTenantScope: false,
            fields: {
                name: ConfigurationGenerator.fields.fieldString(),
                addresses: forwardList("customerAddressRef3", "Content__repro__addresses3"),
            },
        });
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "addresses3",
            disableTenantScope: false,
            fields: {
                name: ConfigurationGenerator.fields.fieldString(),
                customers: backwardsList("addressCustomerBack3", "Content__repro__customers3"),
            },
        });
        await test.enableMongoAdapter();
        await test.beforeAll();
    });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => { await test.beforeEach(); });
    afterEach(async () => { await test.afterEach(); });

    /** A request filter of the given conditions. */
    const filterOf = (fields: Record<string, unknown>): IFilter => ({ _hid: "", fields: fields as IFilter["fields"] });

    const adminUser = (): User => test.createUser(ContentGenerator.users.user([
        ContentGenerator.users.permission("Content", ["all"]),
    ]));

    it("finds and counts by backwards filter; by-id reads carry the virtual field", async () => {
        const user = adminUser();
        const address = await ContentResolver.getInstance().createContent({
            user, bundle: "repro", entity: "addresses2", content: { name: "Main street" },
        });
        const customer = await ContentResolver.getInstance().createContent({
            user, bundle: "repro", entity: "customers2",
            content: { name: "ACME", addresses: [String(address._hid)] },
        });

        const found = await ContentResolver.getInstance().findContent({
            user, bundle: "repro", entity: "addresses2",
            filter: filterOf({ customers: { $in: [String(customer._hid)] } }),
        });
        expect(found.data).toHaveLength(1);
        expect(String(found.data[0]._hid)).toBe(String(address._hid));
        // The COUNT walks the same lookup (the rewritten `customers._id`
        // filter key previously skipped it and reported 0).
        expect(found.length).toBe(1);

        // By-id reads resolve the virtual field like list reads do — the
        // reference widget re-checks its selected value against the filter
        // client-side and used to clear valid selections.
        const byId = await ContentResolver.getInstance().getContentById({
            user, bundle: "repro", entity: "addresses2", id: String(address._hid),
        });
        expect(byId.customers).toEqual([String(customer._hid)]);
    });

    it("builds a $in filter WITHOUT phantom $eq/$ne marker conditions", () => {
        const schema = ContentService.getInstance().getContentSchemaByName("repro", "addresses");
        const customerHid = "Content__repro__customers.657b2407a7c3fb2008e1c200";

        const built = FilterService.getInstance().getFilterSchema(schema).build(filterOf({ customers: { $in: [customerHid] } }));

        // The hid value must survive UNCONVERTED (the adapter converts to
        // ObjectId + rewrites the path for the $lookup later) and the unused
        // operator slots must stay ABSENT.
        expect(built.values.fields).toEqual({
            customers: { $in: [customerHid] },
        });
    });

    describe("$exists means has / has no referencing record", () => {
        /**
         * Address A is referenced by customer C1, B by nobody, D only by C2, which is
         * soft-deleted — so D counts as unreferenced.
         */
        interface ISeed { user: User; A: string; B: string; D: string; C1: string; C2: string }

        async function seed(): Promise<ISeed> {
            const user = adminUser();
            const resolver = ContentResolver.getInstance();
            const create = async (entity: string, content: IValues): Promise<string> =>
                String((await resolver.createContent({ user, bundle: "repro", entity, content }))._hid);
            const A = await create("addresses2", { name: "A" });
            const B = await create("addresses2", { name: "B" });
            const D = await create("addresses2", { name: "D" });
            const C1 = await create("customers2", { name: "C1", addresses: [A] });
            const C2 = await create("customers2", { name: "C2", addresses: [D] });
            await resolver.deleteContent({ user, bundle: "repro", entity: "customers2", id: C2 });
            return { user, A, B, D, C1, C2 };
        }

        /**
         * The names of the addresses a filter matches. The page, its reported length and the
         * hid-only read (select all matching) must agree — they are three queries.
         */
        async function namesMatching(user: User, fields: Record<string, unknown>, entity = "addresses2", tenant?: string): Promise<string[]> {
            const resolver = ContentResolver.getInstance();
            const found = await resolver.findContent({ user, bundle: "repro", entity, filter: filterOf(fields), tenant });
            const hids = await resolver.findContentHids({ user, bundle: "repro", entity, filter: filterOf(fields), tenant });
            const foundHids = found.data.map((row) => String(row._hid)).sort();
            expect(found.length).toBe(found.data.length);
            expect(hids.length).toBe(found.data.length);
            expect([...hids.data].sort()).toEqual(foundHids);
            return found.data.map((row) => String(row.name)).sort();
        }

        it("$exists: false finds the addresses nobody (alive) references", async () => {
            const { user } = await seed();
            expect(await namesMatching(user, { customers: { $exists: false } })).toEqual(["B", "D"]);
        });

        it("$exists: true finds the referenced addresses only", async () => {
            const { user } = await seed();
            expect(await namesMatching(user, { customers: { $exists: true } })).toEqual(["A"]);
        });

        it("$not: { $exists: true } is $exists: false", async () => {
            const { user } = await seed();
            expect(await namesMatching(user, { customers: { $not: { $exists: true } } })).toEqual(["B", "D"]);
        });

        it("$exists inside $or and $and — find, count and hids agree", async () => {
            const { user } = await seed();
            expect(await namesMatching(user, { $or: [{ customers: { $exists: false } }, { name: { $eq: "zzz" } }] })).toEqual(["B", "D"]);
            expect(await namesMatching(user, { $or: [{ customers: { $exists: true } }, { name: { $eq: "zzz" } }] })).toEqual(["A"]);
            expect(await namesMatching(user, { $and: [{ customers: { $exists: true } }, { name: { $eq: "A" } }] })).toEqual(["A"]);
            expect(await namesMatching(user, { $and: [{ $or: [{ customers: { $exists: false } }, { name: { $eq: "A" } }] }] })).toEqual(["A", "B", "D"]);
        });

        it("a backwards $in inside $or narrows like a top-level one (used to crash Mongo)", async () => {
            const { user, C1 } = await seed();
            expect(await namesMatching(user, { $or: [{ customers: { $in: [C1] } }, { name: { $eq: "B" } }] })).toEqual(["A", "B"]);
            expect(await namesMatching(user, { $and: [{ customers: { $in: [C1] } }, { name: { $eq: "A" } }] })).toEqual(["A"]);
        });

        it("$in and $exists on the same backwards field combine", async () => {
            const { user, C1 } = await seed();
            expect(await namesMatching(user, { customers: { $in: [C1], $exists: true } })).toEqual(["A"]);
        });

        it("a $not holding $exists next to $in negates both together, like the in-memory evaluation", async () => {
            const { user, C1 } = await seed();
            const resolver = ContentResolver.getInstance();
            // E is referenced by a live customer other than C1: in the list, but not in `$in`.
            const E = String((await resolver.createContent({ user, bundle: "repro", entity: "addresses2", content: { name: "E" } }))._hid);
            await resolver.createContent({ user, bundle: "repro", entity: "customers2", content: { name: "C3", addresses: [E] } });
            const rows = (await resolver.findContent({ user, bundle: "repro", entity: "addresses2" })).data;
            const schema = ContentService.getInstance().getContentSchemaByName("repro", "addresses2");
            const notInC1AndListed = { $not: { $in: [C1], $exists: true } };
            const cases: Array<[Record<string, unknown>, string[]]> = [
                // NOT (referenced by C1 AND referenced at all) — E is referenced, just not by C1.
                [{ customers: notInC1AndListed }, ["B", "D", "E"]],
                // NOT (referenced by C1 AND referenced by none) — never both, so every address.
                [{ customers: { $not: { $exists: false, $in: [C1] } } }, ["A", "B", "D", "E"]],
                // Next to an `$or` of the same document, and inside an `$or` / `$and` branch.
                [{ $or: [{ name: { $eq: "B" } }, { name: { $eq: "E" } }], customers: notInC1AndListed }, ["B", "E"]],
                [{ $or: [{ customers: notInC1AndListed }, { name: { $eq: "A" } }] }, ["A", "B", "D", "E"]],
                [{ $and: [{ customers: notInC1AndListed }, { name: { $ne: "B" } }] }, ["D", "E"]],
            ];
            const results: Array<{ inMemory: string[]; mongo: string[] }> = [];
            for (const [fields] of cases) {
                const built = FilterService.getInstance().getFilterSchema(schema).build(filterOf(fields));
                const inMemory = new Query(built.values.fields as Record<string, unknown>)
                    .find<IValues>(rows).all().map((row) => String(row.name)).sort();
                results.push({ inMemory, mongo: await namesMatching(user, fields) });
            }
            expect(results).toEqual(cases.map(([, expected]) => ({ inMemory: expected, mongo: expected })));
        });

        it("a soft-deleted referencing record is neither matched by $in nor listed on the read", async () => {
            const { user, A, D, C1, C2 } = await seed();
            expect(await namesMatching(user, { customers: { $in: [C2] } })).toEqual([]);

            const resolver = ContentResolver.getInstance();
            const byIdD = await resolver.getContentById({ user, bundle: "repro", entity: "addresses2", id: D });
            expect(Object.prototype.hasOwnProperty.call(byIdD, "customers")).toBe(false);
            // The read shape of a referenced record stays a list of hids.
            const byIdA = await resolver.getContentById({ user, bundle: "repro", entity: "addresses2", id: A });
            expect(byIdA.customers).toEqual([C1]);
        });

        it("the mingo-backed in-memory evaluation of the built filter matches the Mongo result", async () => {
            const { user, C1 } = await seed();
            const resolver = ContentResolver.getInstance();
            const rows = (await resolver.findContent({ user, bundle: "repro", entity: "addresses2" })).data;
            const schema = ContentService.getInstance().getContentSchemaByName("repro", "addresses2");
            const cases: Array<Record<string, unknown>> = [
                { customers: { $exists: false } },
                { customers: { $exists: true } },
                { customers: { $not: { $exists: true } } },
                { $or: [{ customers: { $in: [C1] } }, { name: { $eq: "B" } }] },
            ];
            for (const fields of cases) {
                const built = FilterService.getInstance().getFilterSchema(schema).build(filterOf(fields));
                const inMemory = new Query(built.values.fields as Record<string, unknown>)
                    .find<IValues>(rows).all().map((row) => String(row.name)).sort();
                expect(inMemory).toEqual(await namesMatching(user, fields));
            }
        });

        it("keeps the tenant scope of the list", async () => {
            const user = adminUser();
            const resolver = ContentResolver.getInstance();
            const create = async (entity: string, content: IValues, tenant: string): Promise<string> =>
                String((await resolver.createContent({ user, bundle: "repro", entity, content, tenant }))._hid);
            const A1 = await create("addresses3", { name: "A1" }, TENANT);
            await create("addresses3", { name: "B1" }, TENANT);
            const A2 = await create("addresses3", { name: "A2" }, OTHER_TENANT);
            await create("addresses3", { name: "B2" }, OTHER_TENANT);
            await create("customers3", { name: "C1", addresses: [A1] }, TENANT);
            await create("customers3", { name: "C2", addresses: [A2] }, OTHER_TENANT);

            expect(await namesMatching(user, { customers: { $exists: false } }, "addresses3", TENANT)).toEqual(["B1"]);
            expect(await namesMatching(user, { customers: { $exists: true } }, "addresses3", TENANT)).toEqual(["A1"]);
            expect(await namesMatching(user, { customers: { $exists: false } }, "addresses3", OTHER_TENANT)).toEqual(["B2"]);
        });
    });

    /**
     * A list read cuts its page before the backwards lookups when nothing after them reads a
     * looked-up field — only then is the cut the same on either side. A condition on a backwards
     * list (`$exists` on its first entry, `$in` on its ids) can only be tested after the lookup,
     * so the page must be cut after it: cut before, a page of referenced records would be matched
     * against `$exists: false` and come back empty while the count still reports the matches.
     */
    describe("paging next to the backwards lookups", () => {
        /** Addresses A–F, sorted by name: A–D referenced by a live customer, E and F by none. */
        async function seedPages(): Promise<{ user: User; C1: string }> {
            const user = adminUser();
            const resolver = ContentResolver.getInstance();
            const create = async (entity: string, content: IValues): Promise<string> =>
                String((await resolver.createContent({ user, bundle: "repro", entity, content }))._hid);
            const referenced: string[] = [];
            for (const name of ["A", "B", "C", "D"]) {
                referenced.push(await create("addresses2", { name }));
            }
            await create("addresses2", { name: "E" });
            await create("addresses2", { name: "F" });
            const C1 = await create("customers2", { name: "C1", addresses: referenced });
            return { user, C1 };
        }

        /** Every page of one row by name, until the first empty one: its names and reported length. */
        async function pagesOf(user: User, fields: Record<string, unknown>): Promise<Array<{ names: string[]; length: number }>> {
            const pages: Array<{ names: string[]; length: number }> = [];
            for (let skip = 0; skip < 10; skip++) {
                const page = await ContentResolver.getInstance().findContent({
                    user, bundle: "repro", entity: "addresses2", filter: filterOf(fields), sort: { name: 1 }, limit: 1, skip,
                });
                pages.push({ names: page.data.map((row) => String(row.name)), length: page.length });
                if (page.data.length === 0) {
                    break;
                }
            }
            return pages;
        }

        it("cuts the page after a backwards $exists or $in is applied — every page and its count agree", async () => {
            const { user, C1 } = await seedPages();

            expect(await pagesOf(user, { customers: { $exists: false } })).toEqual([
                { names: ["E"], length: 2 }, { names: ["F"], length: 2 }, { names: [], length: 2 },
            ]);
            expect((await pagesOf(user, { customers: { $exists: true } })).map((page) => page.names)).toEqual([["A"], ["B"], ["C"], ["D"], []]);
            expect(await pagesOf(user, { $or: [{ customers: { $exists: false } }, { name: { $eq: "A" } }] })).toEqual([
                { names: ["A"], length: 3 }, { names: ["E"], length: 3 }, { names: ["F"], length: 3 }, { names: [], length: 3 },
            ]);
            expect((await pagesOf(user, { customers: { $not: { $in: [C1] } } })).map((page) => page.names)).toEqual([["E"], ["F"], []]);
        });

        it("cuts the page before the lookups when neither a condition nor the sort reads a backwards list", async () => {
            const { user } = await seedPages();
            const exec = jest.spyOn(Mongoose.Aggregate.prototype, "exec");
            /** Where the page and the first lookup sit in the paged pipeline of one list read. */
            const stagesOf = async (fields: Record<string, unknown>): Promise<{ limit: number; lookup: number }> => {
                exec.mockClear();
                await ContentResolver.getInstance().findContent({
                    user, bundle: "repro", entity: "addresses2", filter: filterOf(fields), sort: { name: 1 }, limit: 1,
                });
                const paged = exec.mock.contexts
                    .map((context) => (context as Mongoose.Aggregate<unknown>).pipeline())
                    .find((stages) => stages.some((stage) => "$limit" in stage));
                return {
                    limit: paged?.findIndex((stage) => "$limit" in stage) ?? -1,
                    lookup: paged?.findIndex((stage) => "$lookup" in stage) ?? -1,
                };
            };
            try {
                const plain = await stagesOf({ name: { $ne: "zzz" } });
                const backwards = await stagesOf({ customers: { $exists: false } });
                expect({
                    plainPagedFirst: plain.lookup >= 0 && plain.limit >= 0 && plain.limit < plain.lookup,
                    backwardsPagedAfter: backwards.lookup >= 0 && backwards.limit > backwards.lookup,
                }).toEqual({ plainPagedFirst: true, backwardsPagedAfter: true });
            } finally {
                exec.mockRestore();
            }
        });
    });

    describe("reference.sort orders the looked-up records", () => {
        it("ascending and descending by a field of the referencing records, on by-id and list reads", async () => {
            const user = adminUser();
            const resolver = ContentResolver.getInstance();
            const address = String((await resolver.createContent({ user, bundle: "repro", entity: "addresses2", content: { name: "A" } }))._hid);
            const create = async (name: string): Promise<string> => String((await resolver.createContent({
                user, bundle: "repro", entity: "customers2", content: { name, addresses: [address] },
            }))._hid);
            // Created out of order, so insertion order is not the sorted order.
            const beta = await create("Beta");
            const alpha = await create("Alpha");
            const gamma = await create("Gamma");

            const byId = await resolver.getContentById({ user, bundle: "repro", entity: "addresses2", id: address });
            expect(byId.customersByName).toEqual([alpha, beta, gamma]);
            expect(byId.customersByNameDesc).toEqual([gamma, beta, alpha]);

            const listed = await resolver.findContent({ user, bundle: "repro", entity: "addresses2" });
            expect(listed.data[0].customersByName).toEqual([alpha, beta, gamma]);
            expect(listed.data[0].customersByNameDesc).toEqual([gamma, beta, alpha]);
        });
    });
});
