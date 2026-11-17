import { jest } from "@jest/globals";
import type { IValues } from "../fields/BaseCollection.js";
import type { IField } from "../fields/Field.js";
import BaseCollection from "../fields/BaseCollection.js";
import EntityService from "../entities/EntityService.js";
import FieldService from "../fields/FieldService.js";
import Resolver from "../resolver/Resolver.js";
import Schema from "./Schema.js";
import { HUB_REFERENCES, populateByLevel, populateByPath, REEXPANSION_BUDGET, REEXPANSION_BYTES } from "./SchemaUtils.js";
import HerpId from "../utils/idProvider/IdProvider.js";
import { MAX_VALUE_DEPTH } from "../utils/valuePaths.js";
import TestSetup from "../../../test/TestSetup.js";

/**
 * @file populateByLevel expands a record at every place that names it, up to maxLevel, whatever the
 * order of the keys: a record named by two siblings, a diamond, a record met deep first and
 * shallow later, a field two fields of an entity share. Only a real cycle stays as the record's
 * own values (a hid still being expanded on its own path), and the run ends. Each hid is resolved
 * once per run, every place gets its own copy, and a field's definition is never written into.
 * The bounds: the walk goes level by level, so a record's first expansion is at its shallowest
 * place. Expanding a record again costs the records that expansion places, in number and in bytes,
 * out of the budgets of the run, admitted by the larger part of either budget they take: a repeated
 * owner is expanded at every place, a hub (a record naming more than HUB_REFERENCES records) is never
 * expanded again, and a record placing large records does not cut the cheap owners. A deeper level
 * keeps every record and widget a shallower one places on its levels. Without maxLevel any record
 * other than a field is expanded at its shallowest place only. The walk follows the schema's field
 * order and sorted keys, never the stored key order, and places no record deeper than
 * MAX_VALUE_DEPTH. A run can take a share of the budgets (a list page gives each row its part), and
 * a field at the depth keeps its widget as a hid. A field's own shape (its `fields` and `items`) is
 * walked beyond maxLevel too (the aiTasks column case): its first walk in a run is free, a later
 * walk is paid, a walk of the shape alone from a budget of its own, and a field whose full walk
 * does not fit keeps its shape when that fits, so a deeper maxLevel keeps it. Without maxLevel a
 * field walked again gets its shape alone, free in the root's own shape (but for a keyValue's items,
 * which boot shares: walked again they are paid), and its widgets stay at its first place. By path, populateByPath pays a repeated expansion from the same budgets and gives
 * a hid one free expansion per asked path below it, in the schema's field order whatever the order
 * of the query; a reference is named by its fields (no list index, no keyValue key, a document field
 * named by a number kept), and the walk order is one total order, the same as by level for keyValue
 * keys. The sizes in the comments come from the budget constants and the measured output. The menu
 * cases are in ViewResolver.repeatedMenus.
 */

const BUNDLE = "Bundle.6aeb45dd548b285a280496fd";
const NODE = "Content__graph__node";
const node = (hex: string): string => `${NODE}.${hex}`;

const ROOT = node("6aeb45dab859a33859d5f693");
const M = node("6aeb45dafe300e98200929e8");
const W = node("6aeb45db0ebb21f5535c8e0f");
const Z = node("6aeb45db9e63787a8e77b693");
const A = node("6aeb45db2e7be7838ba00820");
const B = node("6aeb45db5706449e70315973");
const SELF = node("6aeb45dbc2bb3671e79c5fd4");
const R = node("6aeb45dc05184c69238a324f");
const X = node("6aeb45dc8ea6b13cf30f5ba1");
const Y = node("6aeb45dc79eaa983b5f88b7a");
const DZ = node("6aeb45dcc938482e17f56be8");
const Q = node("6aeb45dc1f692f00e49bff89");
const S = node("6aeb45ddaaa96043d41c6f9f");

/** Twenty layers of two records each, every record naming both of the next layer: 2^20 paths. */
const LAYERED = [
    "6aeb471243c7412383124877", "6aeb471297989e1147315ed4", "6aeb471239ef40af25dfb469", "6aeb4713ebabbf370e0c7287",
    "6aeb471384e6d145c73a3c0b", "6aeb4713414a241edceffa2c", "6aeb47137b6a05f65a21e660", "6aeb47147275f3822770aaeb",
    "6aeb4714c58604c6a2c7dd5f", "6aeb4714eb0b917515c756d2", "6aeb4714c4cbb92298b0433d", "6aeb471579497ade2136a447",
    "6aeb4715d3f549a035c4585a", "6aeb47151b50c04ccc52f620", "6aeb47153db86e4ca8cb79c0", "6aeb4716896cfef2f65ed352",
    "6aeb471606a7be7d5fdf697b", "6aeb4716a4e2cab93a0a2136", "6aeb47169e69aa75fc1b3ffb", "6aeb47162bb1e9ae5c55e155",
    "6aeb4717de732a5eab5a4fd1", "6aeb4717a7545c4a5d020c84", "6aeb4717a419221c994fb2b0", "6aeb4717ffffd95c4a507752",
    "6aeb4718d8a7707264985ca2", "6aeb47184506fb062acbb6aa", "6aeb4718803c6fe4c2cd780e", "6aeb47181095f05894f6bb47",
    "6aeb47192fe68ae9edc6640e", "6aeb47192e9b81dcf56f3510", "6aeb4719d13aa1a673d08f81", "6aeb471970cc92d26ab7440a",
    "6aeb4719c7226026c23fe9a6", "6aeb471ab88b0af4a5c56ba6", "6aeb471a501063dd3d23a637", "6aeb471a65a5b95e37ffbd02",
    "6aeb471aa6ce9097a788b03e", "6aeb471b586fe602a255ef92", "6aeb471b16fc42b1ae6b285d", "6aeb471bf34de742d49c5be8",
].map(node);
const LAYERED_ROOT = node("6aeb471bdcfa3d6f8f06e12f");

/** The fields of the entity whose two fields share one document field. */
const STREET = "Field__string.6aeb45dd580148fb45a1b257";
const ADDRESS = "Field__document.6aeb45ddb81645249a23d614";
const SHIPMENT = "Entity.6aeb45dd4749cf39b4f9d2f1";

/** An aiTasks-like column field: a block whose `list` choice nests a document three fields deep. */
const KIND = "Field__block.6aeb572d2e9efa9a348b7e9f";
const KIND_SEARCH = "Field__document.6aeb572dabff19915d1eee89";
const KIND_LIST = "Field__document.6aeb572db83c1c98fd2caa97";
const KIND_SORT = "Field__document.6aeb572d513784eae3a31668";
const KIND_LIMIT = "Field__number.6aeb572e6a42027a7166de1f";
const KIND_SORT_FIELD = "Field__string.6aeb572e4af934a6bac54921";
const KIND_DIRECTION = "Field__string.6aeb572e91666ed072a917db";
const SYSTEM_FIELDS = {
    createdBy: "Field__reference.6075957b7867c07d94d7c841",
    createdAt: "Field__date.6075958f7f15687dd627c75e",
    updatedBy: "Field__reference.607599f7fab2fd835017bd59",
    updatedAt: "Field__date.60759a42b274fe83b67b6671",
    deleted: "Field__boolean.60758af6c22ee9738dd0898f",
};

const field = (name: string, fieldType: string, extra: Record<string, unknown> = {}): IField => ({
    type: "field", bundle: BUNDLE, name, label: name, fieldType, optional: true, ...extra,
});
const reference = (name: string): IField => field(name, "reference", { reference: { type: NODE } });

const nodeSchema = new Schema(NODE).load({
    title: field("title", "string"),
    left: reference("left"),
    right: reference("right"),
    next: reference("next"),
    links: field("links", "multiple", { items: reference("links") }),
    text: field("text", "string"),
});

/** The node schema of the random graphs: references in documents, lists of documents, keyValues and a referenceMultiple too. */
const richSchema = new Schema(NODE).load({
    title: field("title", "string"),
    left: reference("left"),
    right: reference("right"),
    next: reference("next"),
    links: field("links", "multiple", { items: reference("links") }),
    many: field("many", "referenceMultiple", { reference: { type: NODE } }),
    doc: field("doc", "document", { fields: { a: reference("a"), b: reference("b"), rows: field("rows", "multiple", { items: field("row", "document", { fields: { item: reference("item") } }) }) } }),
    map: field("map", "keyValue", { items: reference("map") }),
});

/** A seeded random number generator (mulberry32), so a failing graph can be found again. */
function seeded(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6D2B79F5) >>> 0;
        let mixed = state;
        mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
        mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
        return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
}

/** The same values with the keys of every object in a shuffled order: the order the keys were stored in. */
function shuffledKeys(value: unknown, random: () => number): unknown {
    if (Array.isArray(value)) {
        return value.map((item) => shuffledKeys(item, random));
    }
    if (value === null || typeof value !== "object") {
        return value;
    }
    const entries = Object.entries(value as IValues);
    for (let index = entries.length - 1; index > 0; index -= 1) {
        const other = Math.floor(random() * (index + 1));
        [entries[index], entries[other]] = [entries[other], entries[index]];
    }
    return Object.fromEntries(entries.map(([key, child]) => [key, shuffledKeys(child, random)]));
}

/** The keys sorted at every depth, to compare two outputs whatever the order of their keys. */
function canonical(value: unknown): unknown {
    if (Array.isArray(value)) {
        return value.map(canonical);
    }
    if (value === null || typeof value !== "object") {
        return value;
    }
    return Object.fromEntries(Object.keys(value as IValues).sort().map((key) => [key, canonical((value as IValues)[key])]));
}

/** A record of the graph: its title is the last part of its name. */
const record = (hid: string, values: IValues = {}): IValues => ({ _hid: hid, title: hid.slice(-4), ...values });

/** Every populated record (an object with a `_hid`) below the top of `value`. */
function placedRecords(value: unknown, depth = 0): number {
    if (Array.isArray(value)) {
        return value.reduce<number>((sum, item) => sum + placedRecords(item, depth + 1), 0);
    }
    if (value === null || typeof value !== "object") {
        return 0;
    }
    const own = depth > 0 && typeof (value as IValues)._hid === "string" ? 1 : 0;
    return own + Object.values(value as IValues).reduce<number>((sum, child) => sum + placedRecords(child, depth + 1), 0);
}

/** The paths where `smaller` holds a populated record that `larger` does not hold at the same place. */
function missingIn(larger: unknown, smaller: unknown, path = ""): Array<string> {
    if (Array.isArray(smaller)) {
        return smaller.flatMap((item, index) => missingIn(Array.isArray(larger) ? larger[index] : undefined, item, `${path}.${index}`));
    }
    if (smaller === null || typeof smaller !== "object") {
        return [];
    }
    const own = (smaller as IValues)._hid !== undefined && (larger === null || typeof larger !== "object" || (larger as IValues)._hid !== (smaller as IValues)._hid) ? [path] : [];
    const below = larger !== null && typeof larger === "object" ? larger as IValues : {};
    return [...own, ...Object.entries(smaller as IValues).flatMap(([key, child]) => missingIn(below[key], child, `${path}.${key}`))];
}

describe("populateByLevel expands a record at every place that names it", () => {
    const test = new TestSetup();
    let served: { mockRestore: () => void } | undefined;
    /** The hids the populate asked the Resolver for, in order. */
    let asked: Array<string> = [];

    for (const configuration of [
        { _hid: BUNDLE, type: "bundle", name: "cycleguard", label: "Cycle guard" },
        { _hid: STREET, type: "field", bundle: BUNDLE, name: "street", label: "Street", fieldType: "string", optional: true },
        { _hid: ADDRESS, type: "field", bundle: BUNDLE, name: "address", label: "Address", fieldType: "document", optional: true, fields: { street: STREET } },
        { _hid: SHIPMENT, type: "entity", bundle: BUNDLE, name: "shipment", label: "Shipment", disableTenantScope: true, fields: { ...SYSTEM_FIELDS, billing: ADDRESS, shipping: ADDRESS } },
        { _hid: KIND_LIMIT, type: "field", bundle: BUNDLE, name: "resultLimit", label: "Result limit", fieldType: "number", optional: true },
        { _hid: KIND_SORT_FIELD, type: "field", bundle: BUNDLE, name: "sortField", label: "Sort by", fieldType: "string", optional: true },
        { _hid: KIND_DIRECTION, type: "field", bundle: BUNDLE, name: "direction", label: "Direction", fieldType: "string", optional: true },
        { _hid: KIND_SORT, type: "field", bundle: BUNDLE, name: "sort", label: "Sort", fieldType: "document", optional: true, fields: { field: KIND_SORT_FIELD, direction: KIND_DIRECTION } },
        { _hid: KIND_SEARCH, type: "field", bundle: BUNDLE, name: "search", label: "Search", fieldType: "document", optional: true, fields: { resultLimit: KIND_LIMIT } },
        { _hid: KIND_LIST, type: "field", bundle: BUNDLE, name: "list", label: "List", fieldType: "document", optional: true, fields: { resultLimit: KIND_LIMIT, sort: KIND_SORT } },
        { _hid: KIND, type: "field", bundle: BUNDLE, name: "kind", label: "Kind", fieldType: "block", optional: true, fields: { search: KIND_SEARCH, list: KIND_LIST } },
    ]) {
        test.addConfiguration(configuration);
    }

    /** Serves the graph's records from memory and every other hid as the Resolver does. */
    function serve(records: Array<IValues>, schema: Schema = nodeSchema): Map<string, BaseCollection> {
        const byHid = new Map(records.map((values) => [String(values._hid), new BaseCollection(values, schema)]));
        const real = Resolver.resolve.bind(Resolver);
        asked = [];
        served = jest.spyOn(Resolver, "resolve").mockImplementation((async (type: string, hid: string) => {
            asked.push(String(hid));
            const found = byHid.get(String(hid));
            if (found) {
                return found;
            }
            if (String(hid).startsWith(`${NODE}.`)) {
                throw new Error(`no record ${hid}`);
            }
            return real(type as "BaseCollection", hid);
        }) as unknown as typeof Resolver.resolve);
        return byHid;
    }

    const populate = async (root: IValues, maxLevel?: number): Promise<IValues> =>
        populateByLevel({ maxLevel, data: new BaseCollection(root, nodeSchema) });

    beforeAll(async () => {
        await test.beforeAll();
    });

    afterEach(async () => {
        served?.mockRestore();
        served = undefined;
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    describe("a record named at several places", () => {
        const records = [record(M, { next: W }), record(W, { next: Z }), record(Z, { next: M })];
        /** M expanded at level 1, W at level 2, Z placed with its own values at the bottom. */
        const expandedM = {
            _hid: M, title: M.slice(-4), _label: M.slice(-4),
            next: {
                _hid: W, title: W.slice(-4), _label: W.slice(-4),
                next: { _hid: Z, title: Z.slice(-4), _label: Z.slice(-4), next: M },
            },
        };

        it("expands a record two siblings name at both places", async () => {
            serve(records);
            const out = await populate(record(ROOT, { left: M, links: [M] }), 3);

            expect(out.left).toEqual(expandedM);
            expect(out.links).toEqual([expandedM]);
        });

        it("gives the same result whatever the order of the keys", async () => {
            serve(records);
            const linksFirst = await populate(record(ROOT, { links: [M], left: M }), 3);
            const leftFirst = await populate(record(ROOT, { left: M, links: [M] }), 3);

            expect(linksFirst).toEqual(leftFirst);
            expect(linksFirst.left).toEqual(expandedM);
        });

        it("expands a record met deep first at a later, shallower place with the depth left there", async () => {
            serve([record(X, { next: DZ }), record(DZ, { next: Q }), record(Q, { next: S }), record(S)]);
            const out = await populate(record(ROOT, { left: X, right: DZ }), 3);

            // Below X the record is at level 1: its own reference is placed with its own values.
            expect(((out.left as IValues).next as IValues).next).toEqual({ _hid: Q, title: Q.slice(-4), _label: Q.slice(-4), next: S });
            // At the top it is at level 0: one level more.
            expect((out.right as IValues).next).toEqual({
                _hid: Q, title: Q.slice(-4), _label: Q.slice(-4),
                next: { _hid: S, title: S.slice(-4), _label: S.slice(-4) },
            });
        });

        it("expands both branches of a diamond up to maxLevel and no deeper", async () => {
            serve([record(X, { next: DZ }), record(Y, { next: DZ }), record(DZ, { next: Q }), record(Q, { next: S }), record(S)]);
            const diamond = record(R, { left: X, right: Y });
            const bottom = { _hid: DZ, title: DZ.slice(-4), _label: DZ.slice(-4), next: { _hid: Q, title: Q.slice(-4), _label: Q.slice(-4), next: S } };

            const atThree = await populate(diamond, 3);
            expect((atThree.left as IValues).next).toEqual(bottom);
            expect((atThree.right as IValues).next).toEqual(bottom);

            // One level less: the shared record is placed with its own values at both places.
            const atTwo = await populate(diamond, 2);
            expect((atTwo.left as IValues).next).toEqual({ _hid: DZ, title: DZ.slice(-4), _label: DZ.slice(-4), next: Q });
            expect((atTwo.right as IValues).next).toEqual({ _hid: DZ, title: DZ.slice(-4), _label: DZ.slice(-4), next: Q });
        });

        it("resolves each record once per run", async () => {
            serve([record(X, { next: DZ }), record(Y, { next: DZ }), record(DZ, { next: Q }), record(Q, { next: S }), record(S)]);
            await populate(record(R, { left: X, right: Y }), 3);

            expect(asked.filter((hid) => hid === DZ)).toEqual([DZ]);
            expect(asked.filter((hid) => hid === Q)).toEqual([Q]);
        });

        it("gives every place its own copy", async () => {
            const byHid = serve(records);
            const out = await populate(record(ROOT, { left: M, links: [M] }), 3);
            const left = out.left as IValues;
            const linked = (out.links as Array<IValues>)[0];

            expect(linked).not.toBe(left);
            expect(linked.next).not.toBe(left.next);
            (left.next as IValues).title = "changed at one place";
            delete left._label;
            expect((linked.next as IValues).title).toBe(W.slice(-4));
            expect(linked._label).toBe(M.slice(-4));
            expect(byHid.get(W)?.values.title).toBe(W.slice(-4));
            expect(byHid.get(M)?.values).toEqual(record(M, { next: W }));
        });
    });

    describe("a real cycle", () => {
        it("keeps the record that closes it as its own values and ends, with and without maxLevel", async () => {
            serve([record(A, { next: B }), record(B, { next: A })]);
            const closed = { _hid: B, title: B.slice(-4), _label: B.slice(-4), next: { _hid: A, title: A.slice(-4), _label: A.slice(-4), next: B } };

            expect((await populate(record(A, { next: B }))).next).toEqual(closed);
            expect((await populate(record(A, { next: B }), 10)).next).toEqual(closed);
        });

        it("keeps a record naming itself as its own values", async () => {
            serve([record(SELF, { next: SELF })]);
            const out = await populate(record(SELF, { next: SELF }));

            expect(out.next).toEqual({ _hid: SELF, title: SELF.slice(-4), _label: SELF.slice(-4), next: SELF });
        });
    });

    describe("the bound", () => {
        it("ends a run whose paths double at every level, every record expanded at least once", async () => {
            const layered: Array<IValues> = [];
            for (let index = 0; index < LAYERED.length; index += 2) {
                const next = LAYERED.slice(index + 2, index + 4);
                layered.push(record(LAYERED[index], next.length ? { left: next[0], right: next[1] } : {}));
                layered.push(record(LAYERED[index + 1], next.length ? { left: next[0], right: next[1] } : {}));
            }
            serve(layered);
            const started = Date.now();
            const out = await populate(record(LAYERED_ROOT, { left: LAYERED[0], right: LAYERED[1] }), 50);

            expect(Date.now() - started).toBeLessThan(20000);
            // 2^21 places without a bound; expanding a record again is paid from the run's budget.
            expect(placedRecords(out)).toBeLessThan(10000);
            // The first place of each record is expanded: the left edge reaches the bottom.
            let edge: IValues = out;
            for (let layer = 0; layer < LAYERED.length / 2; layer += 1) {
                edge = edge.left as IValues;
                expect(edge._hid).toBe(LAYERED[layer * 2]);
            }
        });

        it("without maxLevel expands any other record than a field at the first place only", async () => {
            serve([record(M, { next: W }), record(W, { next: Z }), record(Z)]);
            const out = await populate(record(ROOT, { left: M, links: [M] }));

            expect(((out.left as IValues).next as IValues).next).toEqual({ _hid: Z, title: Z.slice(-4), _label: Z.slice(-4) });
            expect((out.links as Array<IValues>)[0]).toEqual({ _hid: M, title: M.slice(-4), _label: M.slice(-4), next: W });
        });

        it("without maxLevel expands a record at its shallowest place, whatever the order of the keys", async () => {
            serve([record(M, { next: X }), record(X, { next: Z }), record(Z)]);
            const expandedX = { _hid: X, title: X.slice(-4), _label: X.slice(-4), next: { _hid: Z, title: Z.slice(-4), _label: Z.slice(-4) } };

            // `next` comes first and names X one level deeper, below M: X is still expanded at `left`.
            const deepFirst = await populate(record(ROOT, { next: M, left: X }));
            expect(deepFirst.left).toEqual(expandedX);
            expect((deepFirst.next as IValues).next).toEqual({ _hid: X, title: X.slice(-4), _label: X.slice(-4), next: Z });
            expect(await populate(record(ROOT, { left: X, next: M }))).toEqual(deepFirst);
        });

        it("without maxLevel walks a field's own shape at every place, whatever the key order: free at its first walk, paid below a record that is no field", async () => {
            serve([record(M, { next: ADDRESS })]);
            const street = expect.objectContaining({ _hid: STREET, fieldType: "string" });

            // Met first below another record, then as the record's own field.
            const shapeLast = await populate(record(ROOT, { next: M, left: ADDRESS }));
            expect((((shapeLast.next as IValues).next as IValues).fields as IValues).street).toEqual(street);
            expect(((shapeLast.left as IValues).fields as IValues).street).toEqual(street);

            // Met first as the record's own field, then below another record: its shape there too.
            const shapeFirst = await populate(record(ROOT, { left: ADDRESS, next: M }));
            expect(((shapeFirst.left as IValues).fields as IValues).street).toEqual(street);
            expect((((shapeFirst.next as IValues).next as IValues).fields as IValues).street).toEqual(street);
        });
    });

    describe("the budget of a run, in placed records", () => {
        /**
         * A deal names 40 parties; each party names one owner, one company and one user; the owner
         * names the company and the user; the company lists 340 parties (a backwards list) and the
         * user. Each record expanded at its first place only places 503 records at maxLevel 3, every
         * place expanded 13,880.
         */
        const partyGraph = (keys: "left first" | "right first" = "left first") => {
            const id = (): string => new HerpId(NODE).toString();
            const user = id();
            const owner = id();
            const company = id();
            const parties = Array.from({ length: 40 }, id);
            const others = Array.from({ length: 300 }, id);
            const party = (hid: string): IValues => keys === "left first"
                ? { _hid: hid, title: "party", left: owner, right: company, next: user }
                : { _hid: hid, title: "party", next: user, right: company, left: owner };
            const records: Array<IValues> = [
                { _hid: user, title: "user" },
                { _hid: owner, title: "owner", next: company, left: user },
                { _hid: company, title: "company", links: [...parties, ...others], left: user },
                ...[...parties, ...others].map(party),
            ];
            return { records, parties, deal: { _hid: id(), title: "deal", links: parties } as IValues };
        };


        it("keeps at a deeper level everything a shallower level gives", async () => {
            const { records, deal } = partyGraph();
            serve(records);
            const atThree = await populate(deal, 3);
            const atFour = await populate(deal, 4);

            for (const out of [atThree, atFour]) {
                for (const party of out.links as Array<IValues>) {
                    expect(typeof party.left).toBe("object");
                    expect(typeof (party.left as IValues).next).toBe("object");
                }
            }
            expect(missingIn(atFour, atThree)).toEqual([]);
        });

        it("expands a cheap record again at every place and leaves a hub as its own values, whatever the order of the keys", async () => {
            const leftFirst = partyGraph("left first");
            serve(leftFirst.records);
            const out = await populate(leftFirst.deal, 3);
            const links = out.links as Array<IValues>;

            // The owner (two references) is expanded below every party.
            for (const party of links) {
                expect(typeof (party.left as IValues).next).toBe("object");
            }
            // The company (341 references) is expanded at its first place only; elsewhere its list stays hids.
            const companiesExpanded = links.filter((party) => typeof (((party.right as IValues).links) as Array<unknown>)[0] === "object");
            expect(companiesExpanded).toHaveLength(1);
            expect(companiesExpanded[0]).toBe(links[0]);
            expect(placedRecords(out)).toBeLessThanOrEqual(2 * 503);

            served?.mockRestore();
            const rightFirst = partyGraph("right first");
            serve(rightFirst.records);
            const reordered = await populate(rightFirst.deal, 3);
            const shapeOf = (value: IValues): unknown => (value.links as Array<IValues>).map((party) => [
                typeof (party.left as IValues).next,
                typeof (((party.right as IValues).links) as Array<unknown>)[0],
            ]);
            expect(shapeOf(reordered)).toEqual(shapeOf(out));
            expect(placedRecords(reordered)).toBe(placedRecords(out));
        });

        it("expands a hub that ten records name once at each of them, and its leaves once", async () => {
            const id = (): string => new HerpId(NODE).toString();
            const leaves = Array.from({ length: 1000 }, id);
            const hub = id();
            const parents = Array.from({ length: 10 }, id);
            serve([
                ...leaves.map((leaf) => ({ _hid: leaf, title: "leaf", next: leaf })),
                { _hid: hub, title: "hub", links: leaves },
                ...parents.map((parent) => ({ _hid: parent, title: "parent", next: hub })),
            ]);
            const out = await populate({ _hid: id(), title: "root", links: parents }, 3);

            // 10 parents, the hub at each of them, its 1000 leaves once: every place expanded would be 10,020.
            expect(placedRecords(out)).toBe(1020);
        });
    });

    describe("the size of what an expansion places, and hubs", () => {
        const id = (): string => new HerpId(NODE).toString();

        /** Invoice positions that all name one tax rate; the tax rate names a country listing 5,000 members. */
        const taxGraph = (positions: number) => {
            const members = Array.from({ length: 5000 }, id);
            const country = id();
            const tax = id();
            const items = Array.from({ length: positions }, id);
            const records: Array<IValues> = [
                { _hid: country, title: "country", links: members },
                { _hid: tax, title: "tax rate", next: country },
                ...items.map((item) => ({ _hid: item, title: "position", left: tax })),
            ];
            return { records, country, invoice: { _hid: id(), title: "invoice", links: items } as IValues };
        };

        it("does not expand a cheap shared record again when what it places is large (bytes)", async () => {
            const { records, country, invoice } = taxGraph(100);
            serve(records);
            const out = await populate(invoice, 3);
            const positions = out.links as Array<IValues>;

            // The tax rate is expanded at its first place only: the country (5,000 hids, about 240 KB) is placed once.
            const countries = positions.filter((position) => typeof (position.left as IValues).next === "object");
            expect(countries).toHaveLength(1);
            const placedCountry = (countries[0].left as IValues).next as IValues;
            expect(placedCountry._hid).toBe(country);
            expect(positions.every((position) => typeof position.left === "object")).toBe(true);
            // Expanding every place would place the country 100 times (about 24 MB); at its first place only, 0.27 MB.
            const countryBytes = Buffer.byteLength(JSON.stringify(placedCountry));
            expect(100 * countryBytes).toBeGreaterThan(REEXPANSION_BYTES);
            expect(Buffer.byteLength(JSON.stringify(out))).toBeLessThan(2 * countryBytes);
        });

        it("never expands a hub again, so it does not take the budget of the cheap owners deeper down", async () => {
            const others = Array.from({ length: 400 }, id);
            const company = id();
            const owner = id();
            const owned = [id(), id(), id()];
            const parties = Array.from({ length: 40 }, id);
            serve([
                ...others.map((other) => ({ _hid: other, title: "deal of the company" })),
                { _hid: company, title: "company", links: others },
                ...owned.map((hid) => ({ _hid: hid, title: "owned" })),
                { _hid: owner, title: "owner", left: owned[0], right: owned[1], next: owned[2] },
                ...parties.map((party) => ({ _hid: party, title: "party", left: owner })),
            ]);
            // The company is customer and recipient: named twice on level 0, it would fit the budget there.
            const out = await populate({ _hid: id(), title: "deal", left: company, right: company, links: parties }, 3);

            const owners = (out.links as Array<IValues>).filter((party) => typeof ((party.left as IValues).left) === "object");
            expect(owners).toHaveLength(40);
            const companies = [out.left, out.right].filter((place) => typeof (((place as IValues).links as Array<unknown>)[0]) === "object");
            expect(companies).toEqual([out.left]);
        });
    });

    describe("the order of the walk", () => {
        const id = (): string => new HerpId(NODE).toString();

        it("gives the free expansion to the same place whatever order the keys were stored in", async () => {
            const leaves = Array.from({ length: 600 }, id);
            const customer = id();
            const root = id();
            serve([...leaves.map((leaf) => ({ _hid: leaf, title: "order of the customer" })), { _hid: customer, title: "customer", links: leaves }]);

            const leftFirst = await populate({ _hid: root, title: "invoice", left: customer, right: customer }, 3);
            const rightFirst = await populate({ _hid: root, title: "invoice", right: customer, left: customer }, 3);

            expect(canonical(rightFirst)).toEqual(canonical(leftFirst));
            // The schema names `left` before `right`: the customer is expanded there.
            expect(typeof ((leftFirst.left as IValues).links as Array<unknown>)[0]).toBe("object");
            expect(typeof ((leftFirst.right as IValues).links as Array<unknown>)[0]).toBe("string");
        });

        it("expands the same records below a hub whatever order the keys were stored in", async () => {
            const leaves = Array.from({ length: 600 }, id);
            const [x, b, hub, y, root] = [id(), id(), id(), id(), id()];
            serve([
                ...leaves.map((leaf) => ({ _hid: leaf, title: "leaf" })),
                { _hid: y, title: "y" },
                { _hid: x, title: "x", next: hub, right: y },
                { _hid: b, title: "b", next: hub },
                { _hid: hub, title: "hub", left: x, links: leaves },
            ]);

            const xFirst = await populate({ _hid: root, title: "root", left: x, right: b }, 4);
            const bFirst = await populate({ _hid: root, title: "root", right: b, left: x }, 4);

            expect(canonical(bFirst)).toEqual(canonical(xFirst));
        });

        it("gives the same output for random graphs whatever order their keys were stored in, and a deeper level keeps every record of a shallower one", async () => {
            const random = seeded(1);
            const pick = <T>(list: Array<T>): T => list[Math.floor(random() * list.length)];
            const orderDiffs: Array<string> = [];
            const notMonotonic: Array<string> = [];
            for (let graph = 0; graph < 120; graph += 1) {
                const nodes = Array.from({ length: 3 + Math.floor(random() * 14) }, id);
                const hubLeaves = random() < 0.5 ? Array.from({ length: 100 + Math.floor(random() * 700) }, id) : [];
                const maybe = (chance: number): string | undefined => (random() < chance ? pick(nodes) : undefined);
                const valuesFor = (self: string, isRoot: boolean): IValues => {
                    const values: IValues = { _hid: self, title: "t" };
                    for (const key of ["left", "right", "next"]) {
                        const target = maybe(0.6);
                        if (target) { values[key] = target; }
                    }
                    if (random() < 0.5) { values.links = Array.from({ length: Math.floor(random() * 5) }, () => pick(nodes)); }
                    if (random() < 0.3) { values.many = Array.from({ length: Math.floor(random() * 4) }, () => pick(nodes)); }
                    if (random() < 0.4) {
                        const doc: IValues = {};
                        const a = maybe(0.7);
                        if (a) { doc.a = a; }
                        const b = maybe(0.7);
                        if (b) { doc.b = b; }
                        if (random() < 0.5) { doc.rows = Array.from({ length: Math.floor(random() * 4) }, () => ({ item: pick(nodes) })); }
                        values.doc = doc;
                    }
                    if (random() < 0.3) { values.map = Object.fromEntries(Array.from({ length: Math.floor(random() * 4) }, (_, index) => [`k${index}`, pick(nodes)])); }
                    if (!isRoot && hubLeaves.length > 0 && random() < 0.2) { values.links = [...(Array.isArray(values.links) ? values.links as Array<string> : []), ...hubLeaves]; }
                    if (random() < 0.15) { values.next = self; }
                    return values;
                };
                const records = [...hubLeaves.map((leaf) => ({ _hid: leaf, title: "leaf" })), ...nodes.map((node) => valuesFor(node, false))];
                const root = valuesFor(id(), true);

                serve(records, richSchema);
                const outs: Array<IValues> = [];
                for (const level of [1, 2, 3, 4, 5, 6]) {
                    outs.push(await populateByLevel({ maxLevel: level, data: new BaseCollection(structuredClone(root), richSchema) }));
                }
                for (let index = 0; index + 1 < outs.length; index += 1) {
                    if (missingIn(outs[index + 1], outs[index]).length > 0) { notMonotonic.push(`graph ${graph}, level ${index + 1}`); }
                }
                served?.mockRestore();

                serve(records.map((values) => shuffledKeys(values, random) as IValues), richSchema);
                for (const level of [2, 3, 4]) {
                    const out = await populateByLevel({ maxLevel: level, data: new BaseCollection(shuffledKeys(structuredClone(root), random) as IValues, richSchema) });
                    if (JSON.stringify(canonical(out)) !== JSON.stringify(canonical(outs[level - 1]))) { orderDiffs.push(`graph ${graph}, level ${level}`); }
                }
                served?.mockRestore();
                served = undefined;
            }

            expect(orderDiffs).toEqual([]);
            expect(notMonotonic).toEqual([]);
        }, 120000);
    });

    describe("the depth of a place", () => {
        /** A chain of 40 records below the root, each naming the next by `next`. */
        const chain = () => {
            const id = (): string => new HerpId(NODE).toString();
            const hids = Array.from({ length: 40 }, id);
            const records = hids.map((hid, index) => ({ _hid: hid, title: `n${index}`, ...(index + 1 < hids.length ? { next: hids[index + 1] } : {}) }));
            return { hids, records, root: { _hid: id(), title: "root", next: hids[0] } as IValues };
        };
        /** The value `steps` times `next` below `value`. */
        const below = (value: IValues, steps: number): unknown => {
            let cursor: unknown = value;
            for (let step = 0; step < steps; step += 1) {
                cursor = (cursor as IValues).next;
            }
            return cursor;
        };

        it("never places a record deeper than MAX_VALUE_DEPTH by level: that place keeps its hid", async () => {
            const { hids, records, root } = chain();
            serve(records);
            const out = await populate(root, 40);

            expect((below(out, MAX_VALUE_DEPTH) as IValues)._hid).toBe(hids[MAX_VALUE_DEPTH - 1]);
            expect(below(out, MAX_VALUE_DEPTH + 1)).toBe(hids[MAX_VALUE_DEPTH]);
        });

        it("never places a record deeper than MAX_VALUE_DEPTH by path: that place keeps its hid", async () => {
            const { hids, records, root } = chain();
            serve(records);
            const paths = Array.from({ length: 39 }, (_, index) => Array.from({ length: index + 1 }, () => "next").join("."));
            const out = await populateByPath({ populate: paths, data: new BaseCollection(root, nodeSchema) });

            expect((below(out, MAX_VALUE_DEPTH) as IValues)._hid).toBe(hids[MAX_VALUE_DEPTH - 1]);
            expect(below(out, MAX_VALUE_DEPTH + 1)).toBe(hids[MAX_VALUE_DEPTH]);
        });
    });

    describe("populateByPath pays a repeated expansion from the same budgets", () => {
        const id = (): string => new HerpId(NODE).toString();
        const byPath = async (root: IValues, paths: Array<string>): Promise<IValues> =>
            populateByPath({ populate: paths, data: new BaseCollection(root, nodeSchema) });

        it("does not expand a hub again at every place: a company whose parties all name it", async () => {
            const company = id();
            const parties = Array.from({ length: 120 }, id);
            const root: IValues = { _hid: company, title: "company", links: parties };
            serve([root, ...parties.map((party) => ({ _hid: party, title: "party", left: company }))]);
            const out = await byPath(root, ["links", "links.left", "links.left.links"]);

            // 120 parties and the company below each; every place expanded again would be 14,640 records.
            expect(placedRecords(out)).toBe(240);
            expect((out.links as Array<IValues>).every((party) => typeof ((party.left as IValues).links as Array<unknown>)[0] === "string")).toBe(true);
        });

        it("expands a cheap repeated record again at every place", async () => {
            const owner = id();
            const owned = [id(), id(), id()];
            const parties = Array.from({ length: 40 }, id);
            serve([
                ...owned.map((hid) => ({ _hid: hid, title: "owned" })),
                { _hid: owner, title: "owner", left: owned[0], right: owned[1], next: owned[2] },
                ...parties.map((party) => ({ _hid: party, title: "party", left: owner })),
            ]);
            const out = await byPath({ _hid: id(), title: "deal", links: parties }, ["links", "links.left", "links.left.left"]);

            expect((out.links as Array<IValues>).every((party) => typeof ((party.left as IValues).left) === "object")).toBe(true);
        });

        it("does not expand a shared record again when what it places is large (bytes)", async () => {
            const members = Array.from({ length: 5000 }, id);
            const country = id();
            const tax = id();
            const items = Array.from({ length: 100 }, id);
            serve([
                { _hid: country, title: "country", links: members },
                { _hid: tax, title: "tax rate", next: country },
                ...items.map((item) => ({ _hid: item, title: "position", left: tax })),
            ]);
            const out = await byPath({ _hid: id(), title: "invoice", links: items }, ["links", "links.left", "links.left.next"]);
            const positions = out.links as Array<IValues>;

            expect(positions.filter((position) => typeof (position.left as IValues).next === "object")).toHaveLength(1);
            expect(JSON.stringify(out).length).toBeLessThan(1_000_000);
        });
    });

    describe("the order of the records named again, sizes and budget shares", () => {
        const id = (): string => new HerpId(NODE).toString();
        const byPath = async (root: IValues, paths: Array<string>, schema: Schema = nodeSchema): Promise<IValues> =>
            populateByPath({ populate: paths, data: new BaseCollection(structuredClone(root), schema) });

        it("admits the records named again by the larger part of either budget they take, so a record placing large records does not cut the cheap owners", async () => {
            // The tax rate's country lists 5,000 members (about 240 KB); the owner's company lists 300 deals (about 14 KB).
            const members = Array.from({ length: 5000 }, id);
            const country = id();
            const tax = id();
            const positions = Array.from({ length: 8 }, id);
            const deals = Array.from({ length: 300 }, id);
            const company = id();
            const owner = id();
            const parties = Array.from({ length: 40 }, id);
            serve([
                { _hid: country, title: "country", links: members },
                { _hid: tax, title: "tax rate", next: country },
                ...positions.map((hid) => ({ _hid: hid, title: "position", left: tax })),
                { _hid: company, title: "company", links: deals },
                { _hid: owner, title: "owner", next: company },
                ...parties.map((hid) => ({ _hid: hid, title: "party", left: owner })),
            ]);
            const out = await populate({ _hid: id(), title: "invoice", links: [...positions, ...parties] }, 3);
            const items = out.links as Array<IValues>;

            // Before, the tax rate came first (7 records) and took 1.7 MB of the byte budget: 1 of 40 owners.
            expect(items.filter((item) => item.title === "party" && typeof (item.left as IValues).next === "object")).toHaveLength(40);
            expect(items.filter((item) => item.title === "position" && typeof (item.left as IValues).next === "object")).toHaveLength(1);
        });

        it("counts the size of a record in UTF-8 bytes, not in UTF-16 code units", async () => {
            // A unit of 600,000 CJK characters: 0.6 million code units, but 1.8 MB in UTF-8.
            const unit = id();
            const article = id();
            const positions = Array.from({ length: 4 }, id);
            serve([
                { _hid: unit, title: "unit", text: "中".repeat(600_000) },
                { _hid: article, title: "article", next: unit },
                ...positions.map((hid) => ({ _hid: hid, title: "position", left: article })),
            ]);
            const out = await populate({ _hid: id(), title: "invoice", links: positions }, 3);

            // Placed again at 3 more places the unit would add 5.4 MB (before: counted as 1.8 MB, so placed 4 times).
            expect((out.links as Array<IValues>).filter((position) => typeof (position.left as IValues).next === "object")).toHaveLength(1);
        });

        it("takes a share of the budgets, so a list page gives each row its part of one budget", async () => {
            // 40 positions name one article; the article names a unit of about 20 KB.
            const unit = id();
            const article = id();
            const positions = Array.from({ length: 40 }, id);
            serve([
                { _hid: unit, title: "unit", text: "u".repeat(20_000) },
                { _hid: article, title: "article", next: unit },
                ...positions.map((hid) => ({ _hid: hid, title: "position", left: article })),
            ]);
            const invoice: IValues = { _hid: id(), title: "invoice", links: positions };
            const units = (out: IValues): number => (out.links as Array<IValues>).filter((position) => typeof (position.left as IValues).next === "object").length;
            const paths = ["links", "links.left", "links.left.next"];

            // The whole budget places the unit again at every line (39 x 20 KB); a twentieth (100 KB) does not.
            expect(units(await populate(invoice, 3))).toBe(40);
            expect(units(await populateByLevel({ maxLevel: 3, data: new BaseCollection(structuredClone(invoice), nodeSchema), budgetShare: 1 / 20 }))).toBe(1);
            expect(units(await byPath(invoice, paths))).toBe(40);
            expect(units(await populateByPath({ populate: paths, data: new BaseCollection(structuredClone(invoice), nodeSchema), budgetShare: 1 / 20 }))).toBe(1);
        });

        it("leaves the widget of a field placed at MAX_VALUE_DEPTH a hid: the widget would sit one level deeper", async () => {
            const fieldHid = new HerpId("Field__string").toString();
            const widgetHid = new HerpId("FieldWidget").toString();
            const widgetTypeHid = new HerpId("FieldWidgetType").toString();
            /** The field placed `depth` deep: a chain of nodes by `next`, the last naming the field by `left`. */
            const fieldAt = async (depth: number): Promise<IValues> => {
                const chain = Array.from({ length: depth - 1 }, id);
                const records = new Map<string, BaseCollection>(chain.map((hid, index) => [hid, new BaseCollection(
                    index === chain.length - 1 ? { _hid: hid, title: "n", left: fieldHid } : { _hid: hid, title: "n", next: chain[index + 1] }, nodeSchema)]));
                records.set(fieldHid, new BaseCollection({ _hid: fieldHid, type: "field", bundle: BUNDLE, name: "f", label: "f", fieldType: "string", defaultInputWidget: widgetHid }, new Schema("Field__string")));
                // The real FieldWidget and FieldWidgetType expose these values as properties.
                records.set(widgetHid, Object.assign(new BaseCollection({ _hid: widgetHid, name: "w", widgetType: widgetTypeHid }, new Schema("FieldWidget")), { widgetType: widgetTypeHid }));
                records.set(widgetTypeHid, Object.assign(new BaseCollection({ _hid: widgetTypeHid, name: "wt", forFieldsOf: "Field__string" }, new Schema("FieldWidgetType")), { forFieldsOf: "Field__string" }));
                served?.mockRestore();
                served = jest.spyOn(Resolver, "resolve").mockImplementation((async (_type: string, hid: string) => {
                    const found = records.get(String(hid));
                    if (!found) {
                        throw new Error(`no record ${hid}`);
                    }
                    return found;
                }) as unknown as typeof Resolver.resolve);
                const out = await populateByLevel({ maxLevel: 40, data: new BaseCollection({ _hid: id(), title: "root", next: chain[0] }, nodeSchema) });
                let cursor: unknown = out;
                for (let step = 0; step < chain.length; step += 1) {
                    cursor = (cursor as IValues).next;
                }
                return (cursor as IValues).left as IValues;
            };

            const shallower = await fieldAt(MAX_VALUE_DEPTH - 1);
            expect([shallower._hid, (shallower.defaultInputWidget as IValues)._hid]).toEqual([fieldHid, widgetHid]);
            const atDepth = await fieldAt(MAX_VALUE_DEPTH);
            expect([atDepth._hid, atDepth.defaultInputWidget]).toEqual([fieldHid, widgetHid]);
        });

        it("gives a hid its free expansion once per asked path below it, whatever the order of the paths", async () => {
            const x = id();
            const y = id();
            const leaves = Array.from({ length: 65 }, id);
            serve([{ _hid: x, title: "x", links: leaves, next: y }, { _hid: y, title: "y" }, ...leaves.map((leaf) => ({ _hid: leaf, title: "leaf" }))]);
            const root: IValues = { _hid: id(), title: "root", left: x, right: x };
            const first = await byPath(root, ["left", "left.next", "right", "right.links"]);
            const second = await byPath(root, ["right", "right.links", "left", "left.next"]);

            // x is a hub (65 links), but at `right` it is first expanded with `links`: that is free (before: hids).
            for (const out of [first, second]) {
                expect(typeof (out.left as IValues).next).toBe("object");
                expect(((out.right as IValues).links as Array<unknown>).filter((leaf) => typeof leaf === "object")).toHaveLength(65);
            }
            expect(canonical(second)).toEqual(canonical(first));
        });

        it("gives the free expansion by the schema's field order, not by the order of the populate query", async () => {
            const leaves = Array.from({ length: 600 }, id);
            const customer = id();
            serve([...leaves.map((leaf) => ({ _hid: leaf, title: "order" })), { _hid: customer, title: "customer", links: leaves }]);
            const root: IValues = { _hid: id(), title: "invoice", left: customer, right: customer };
            const expandedAt = (out: IValues): Array<string> => ["left", "right"].filter((key) => typeof (((out[key] as IValues).links as Array<unknown>)[0]) === "object");

            const leftFirst = await byPath(root, ["left", "right", "left.links", "right.links"]);
            const rightFirst = await byPath(root, ["right", "left", "right.links", "left.links"]);
            const repeated = await byPath(root, ["right", "right", "left.links", "left", "right.links", "left.links"]);

            // The customer is a hub: expanded once, at `left` (the schema names it before `right`).
            expect([expandedAt(leftFirst), expandedAt(rightFirst), expandedAt(repeated)]).toEqual([["left"], ["left"], ["left"]]);
            expect(canonical(rightFirst)).toEqual(canonical(leftFirst));
            expect(canonical(repeated)).toEqual(canonical(leftFirst));
        });

        it("orders keyValue keys by their text, also keys equal as numbers, so the stored order does not decide (01 and 001)", async () => {
            const x = id();
            const leaves = Array.from({ length: 65 }, id);
            serve([{ _hid: x, title: "x", links: leaves }, ...leaves.map((leaf) => ({ _hid: leaf, title: "leaf" }))], richSchema);
            const rootHid = id();
            const expandedAt = (out: IValues): Array<string> => Object.entries(out.map as IValues)
                .filter(([, value]) => typeof ((value as IValues).links as Array<unknown>)[0] === "object")
                .map(([key]) => key);

            const first = await byPath({ _hid: rootHid, title: "root", map: { "01": x, "001": x } }, ["map", "map.links"], richSchema);
            const second = await byPath({ _hid: rootHid, title: "root", map: { "001": x, "01": x } }, ["map", "map.links"], richSchema);

            expect([expandedAt(first), expandedAt(second)]).toEqual([["001"], ["001"]]);
            expect(canonical(second)).toEqual(canonical(first));
        });
    });

    describe("a field walked again, its widgets, and the names and order of asked paths", () => {
        const id = (): string => new HerpId(NODE).toString();
        const fieldId = (fieldType: string): string => new HerpId(`Field__${fieldType}`).toString();
        const byPath = async (root: IValues, paths: Array<string>, schema: Schema = nodeSchema): Promise<IValues> =>
            populateByPath({ populate: paths, data: new BaseCollection(structuredClone(root), schema) });

        /** Serves exactly these records, whatever their schema; any other hid is not found. */
        function serveCollections(records: Map<string, BaseCollection>): void {
            served?.mockRestore();
            served = jest.spyOn(Resolver, "resolve").mockImplementation((async (_type: string, hid: string) => {
                const found = records.get(String(hid));
                if (!found) {
                    throw new Error(`no record ${hid}`);
                }
                return found;
            }) as unknown as typeof Resolver.resolve);
        }

        /** A field as the Resolver gives it: its schema is named after its type (`Field__document`). */
        const fieldRecord = (values: IValues): BaseCollection => new BaseCollection(values, new Schema(String(values._hid).split(".")[0]));

        /**
         * Document fields F0 to F{layers}: each names the next one under `width` keys (a shared
         * sub-document, like an address under billing and shipping, nested), the last is a string.
         */
        const shapeChain = (layers: number, width: number): { records: Map<string, BaseCollection>; chain: Array<string> } => {
            const chain = Array.from({ length: layers + 1 }, (_unused, index) => fieldId(index === layers ? "string" : "document"));
            const records = new Map<string, BaseCollection>();
            chain.forEach((hid, index) => {
                const values: IValues = { _hid: hid, type: "field", bundle: BUNDLE, name: `f${index}`, label: `F ${index}`, fieldType: index === layers ? "string" : "document", optional: true };
                if (index < layers) {
                    values.fields = Object.fromEntries(Array.from({ length: width }, (_unused, key) => [`k${key}`, chain[index + 1]]));
                }
                records.set(hid, fieldRecord(values));
            });
            return { records, chain };
        };

        /** The field `layers` steps below `field`, always by the first key. */
        const firstKeyDown = (field: IValues, layers: number): IValues => {
            let cursor = field;
            for (let layer = 0; layer < layers; layer += 1) {
                cursor = (cursor.fields as IValues).k0 as IValues;
            }
            return cursor;
        };

        it("walks a field's own shape for free only the first time in a run, so shared sub-documents in 10 and 15 layers stay within the budgets", async () => {
            const width = 3;
            for (const layers of [10, 15]) {
                const { records, chain } = shapeChain(layers, width);
                serveCollections(records);
                const out = await populateByLevel({ maxLevel: 3, data: new BaseCollection({ _hid: id(), title: "root", left: chain[0] }, nodeSchema) });

                // Every place walked would be (3^(layers + 1) - 1) / 2 fields: 88,573 at 10 layers, 21.5 million at 15.
                // Free are the field at `left` and the first walk of each field, which places `width` fields.
                // A walk again is paid from one of two budgets of the same size: a full walk from the
                // main budget, a walk of the shape alone from the shape budget.
                expect(placedRecords(out)).toBeLessThanOrEqual(1 + layers * width + 2 * REEXPANSION_BUDGET);
                expect(Buffer.byteLength(JSON.stringify(out))).toBeLessThan(REEXPANSION_BYTES);
                // The first walk is free beyond maxLevel too: by the first key every field is placed down to the last.
                expect(firstKeyDown(out.left as IValues, layers)._hid).toBe(chain[layers]);
            }
        });

        it("without maxLevel walks the root's own shape fully, and pays for a field walked again elsewhere", async () => {
            // In the root's own shape (only fields between the root and the place) the walk stays free:
            // the content schema build reads that shape. 2^11 - 1 places, more than the record budget.
            const own = shapeChain(10, 2);
            serveCollections(own.records);
            const inShape = await populateByLevel({ data: new BaseCollection({ _hid: id(), title: "root", left: own.chain[0] }, nodeSchema) });
            expect(placedRecords(inShape)).toBe(2 ** 11 - 1);
            expect(placedRecords(inShape)).toBeGreaterThan(REEXPANSION_BUDGET);

            // Below a record that is no field, a field walked again is paid like any other record.
            const { records, chain } = shapeChain(10, 3);
            const holder = id();
            records.set(holder, new BaseCollection({ _hid: holder, title: "holder", left: chain[0] }, nodeSchema));
            serveCollections(records);
            const below = await populateByLevel({ data: new BaseCollection({ _hid: id(), title: "root", next: holder }, nodeSchema) });
            expect(placedRecords(below)).toBeLessThanOrEqual(2 + 10 * 3 + REEXPANSION_BUDGET);
            expect(firstKeyDown((below.next as IValues).left as IValues, 10)._hid).toBe(chain[10]);
        });

        it("without maxLevel pays for a keyValue's items walked again, also in the root's own shape, and walks a multiple's items fully", async () => {
            /**
             * From the bottom: a string field, then per layer a list field (a keyValue or a multiple)
             * whose items is the field below, and a document field that names the list under `width` keys.
             */
            const listChain = (fieldType: "keyValue" | "multiple", width: number, layers: number): { records: Map<string, BaseCollection>; top: string; bottom: string } => {
                const records = new Map<string, BaseCollection>();
                const add = (values: IValues): string => {
                    const hid = fieldId(String(values.fieldType));
                    records.set(hid, fieldRecord({ _hid: hid, type: "field", bundle: BUNDLE, name: `f${records.size}`, label: `F ${records.size}`, optional: true, ...values }));
                    return hid;
                };
                const bottom = add({ fieldType: "string" });
                let below = bottom;
                for (let layer = 0; layer < layers; layer += 1) {
                    const list = add({ fieldType, items: below });
                    below = add({ fieldType: "document", fields: Object.fromEntries(Array.from({ length: width }, (_unused, key) => [`k${key}`, list])) });
                }
                return { records, top: below, bottom };
            };
            /** The field `layers` layers below `field`, always by the first key and the list's items. */
            const firstListDown = (field: IValues, layers: number): IValues => {
                let cursor = field;
                for (let layer = 0; layer < layers; layer += 1) {
                    cursor = ((cursor.fields as IValues).k0 as IValues).items as IValues;
                }
                return cursor;
            };
            const width = 3;

            // A keyValue takes the registered field for its items at boot: one instance for all its
            // places, so the content schema build does not unfold it. Walked again, it is paid from the
            // shape budget. Every place would be 19,681 fields at 8 layers. Free are the field at `left`
            // and the first walk of each field.
            for (const layers of [6, 8]) {
                const { records, top, bottom } = listChain("keyValue", width, layers);
                serveCollections(records);
                const out = await populateByLevel({ data: new BaseCollection({ _hid: id(), title: "root", left: top }, nodeSchema) });
                expect(placedRecords(out)).toBeLessThanOrEqual(1 + 2 * layers * (width + 1) + REEXPANSION_BUDGET);
                expect(firstListDown(out.left as IValues, layers)._hid).toBe(bottom);
            }

            // A multiple builds its items from their values at boot, at every place, like a document:
            // in the root's own shape its walk again stays free, every place is placed.
            const layers = 6;
            const { records, top, bottom } = listChain("multiple", width, layers);
            serveCollections(records);
            const out = await populateByLevel({ data: new BaseCollection({ _hid: id(), title: "root", left: top }, nodeSchema) });
            let everyPlace = 1;
            for (let layer = 0; layer < layers; layer += 1) {
                everyPlace = 1 + width * (1 + everyPlace);
            }
            expect(placedRecords(out)).toBe(everyPlace);
            expect(everyPlace).toBeGreaterThan(REEXPANSION_BUDGET);
            expect(firstListDown(out.left as IValues, layers)._hid).toBe(bottom);
        });

        it("counts only references for a hub: a document field with more sub-fields than HUB_REFERENCES is walked again", async () => {
            const subFields = Array.from({ length: HUB_REFERENCES + 6 }, () => fieldId("string"));
            const document = fieldId("document");
            const records = new Map<string, BaseCollection>(subFields.map((hid, index) => [hid, fieldRecord({ _hid: hid, type: "field", bundle: BUNDLE, name: `s${index}`, label: `S ${index}`, fieldType: "string", optional: true })]));
            records.set(document, fieldRecord({ _hid: document, type: "field", bundle: BUNDLE, name: "d", label: "D", fieldType: "document", optional: true, fields: Object.fromEntries(subFields.map((hid, index) => [`s${index}`, hid])) }));
            serveCollections(records);
            const out = await populate({ _hid: id(), title: "root", left: document, right: document }, 3);

            for (const place of [out.left, out.right]) {
                expect(Object.values((place as IValues).fields as IValues).filter((sub) => typeof sub === "object")).toHaveLength(subFields.length);
            }
        });

        it("pays for the widgets of a field walked again: large ones stay at the field's first walk, cheap ones go to every place", async () => {
            /** An entity-like record of `count` string fields, each with an input widget of `bytes`, named 40 times in one list. */
            const widgetsOf = async (count: number, bytes: number): Promise<{ out: IValues; widgets: number }> => {
                const records = new Map<string, BaseCollection>();
                const widgetType = new HerpId("FieldWidgetType").toString();
                // The real FieldWidget and FieldWidgetType expose these values as properties.
                records.set(widgetType, Object.assign(new BaseCollection({ _hid: widgetType, name: "wt", forFieldsOf: "Field__string" }, new Schema("FieldWidgetType")), { forFieldsOf: "Field__string" }));
                const fields = Array.from({ length: count }, (_unused, index) => {
                    const widget = new HerpId("FieldWidget").toString();
                    records.set(widget, Object.assign(new BaseCollection({ _hid: widget, name: `w${index}`, widgetType, options: { template: "w".repeat(bytes) } }, new Schema("FieldWidget")), { widgetType }));
                    const hid = fieldId("string");
                    records.set(hid, fieldRecord({ _hid: hid, type: "field", bundle: BUNDLE, name: `f${index}`, label: `F ${index}`, fieldType: "string", optional: true, defaultInputWidget: widget }));
                    return hid;
                });
                const entity = id();
                records.set(entity, new BaseCollection({ _hid: entity, title: "entity", links: fields }, nodeSchema));
                serveCollections(records);
                const out = await populateByLevel({ maxLevel: 3, data: new BaseCollection({ _hid: id(), title: "root", links: Array.from({ length: 40 }, () => entity) }, nodeSchema) });
                const entities = out.links as Array<IValues>;
                // The entity is expanded at every place, and every field is placed there.
                expect(entities.flatMap((placed) => placed.links as Array<unknown>).filter((placed) => typeof placed === "object")).toHaveLength(40 * count);
                const widgets = entities.flatMap((placed) => placed.links as Array<IValues>).filter((placed) => typeof placed.defaultInputWidget === "object").length;
                return { out, widgets };
            };

            // 8 widgets of 50 KB: placed again at 39 places each they would take 15.6 MB (before: 320 widgets, 16 MB).
            const large = await widgetsOf(8, 50_000);
            expect(large.widgets).toBe(8);
            expect(Buffer.byteLength(JSON.stringify(large.out))).toBeLessThan(REEXPANSION_BYTES);
            // 4 widgets of 200 bytes fit both budgets at all 160 places.
            expect((await widgetsOf(4, 200)).widgets).toBe(160);
        });

        /** The keys of `map` whose value is x expanded (its first link an object). */
        const mapExpandedAt = (out: IValues): Array<string> => Object.entries(out.map as IValues)
            .filter(([, value]) => typeof value === "object" && typeof ((value as IValues).links as Array<unknown>)[0] === "object")
            .map(([key]) => key)
            .sort();
        /** x lists 65 leaves: a hub, expanded once only. */
        const hubX = (): string => {
            const x = id();
            const leaves = Array.from({ length: HUB_REFERENCES + 1 }, id);
            serve([{ _hid: x, title: "x", links: leaves }, ...leaves.map((leaf) => ({ _hid: leaf, title: "leaf" }))], richSchema);
            return x;
        };

        it("orders the entries of a keyValue by path in one total order, so every stored order gives one output (02, 010, 01a)", async () => {
            const x = hubX();
            const rootHid = id();
            const orders = [["02", "010", "01a"], ["02", "01a", "010"], ["010", "02", "01a"], ["010", "01a", "02"], ["01a", "02", "010"], ["01a", "010", "02"]];
            const outputs: Array<unknown> = [];
            const expanded: Array<Array<string>> = [];
            for (const stored of orders) {
                const out = await byPath({ _hid: rootHid, title: "root", map: Object.fromEntries(stored.map((key) => [key, x])) }, ["map", "map.01a", "map.links", "map.01a.links"], richSchema);
                outputs.push(canonical(out));
                expanded.push(mapExpandedAt(out));
            }

            // Before, numbers were compared as numbers and other keys as text: 02 < 010 < 01a < 02, three outputs.
            expect(new Set(outputs.map((output) => JSON.stringify(output))).size).toBe(1);
            expect(expanded).toEqual(orders.map(() => ["010"]));
        });

        it("gives the free expansion to the same keyValue key by level and by path", async () => {
            const x = hubX();
            for (const keys of [["9", "10"], ["9.5", "10.5", "1a"], ["1a", "10.5", "9.5"], ["10.5", "9.5", "1a"]]) {
                const root: IValues = { _hid: id(), title: "root", map: Object.fromEntries(keys.map((key) => [key, x])) };
                const byLevel = await populateByLevel({ maxLevel: 2, data: new BaseCollection(structuredClone(root), richSchema) });
                const byPaths = await byPath(root, ["map", "map.links"], richSchema);

                // Both sort the keys as text: "10" before "9", "10.5" before "1a" and "9.5".
                expect([mapExpandedAt(byPaths), mapExpandedAt(byLevel)]).toEqual([[keys.includes("10") ? "10" : "10.5"], [keys.includes("10") ? "10" : "10.5"]]);
            }
        });

        it("populates every entry of a keyValue of references by path, whatever its key, as by level", async () => {
            const y = id();
            serve([{ _hid: y, title: "y" }], richSchema);
            const root: IValues = { _hid: id(), title: "root", map: { "7": y, de: y, "en-GB": y } };
            const kinds = (out: IValues): Record<string, string> => Object.fromEntries(Object.entries(out.map as IValues).map(([key, value]) => [key, typeof value]));

            const byLevel = await populateByLevel({ maxLevel: 1, data: new BaseCollection(structuredClone(root), richSchema) });
            expect(kinds(await byPath(root, ["map"], richSchema))).toEqual({ "7": "object", de: "object", "en-GB": "object" });
            expect(kinds(byLevel)).toEqual({ "7": "object", de: "object", "en-GB": "object" });
        });

        it("names a reference by its fields: a list index and a keyValue key are left out, a document field named by a number is kept", async () => {
            const y = id();
            const numbered = new Schema(NODE).load({
                title: field("title", "string"),
                doc: field("doc", "document", { fields: { "2": reference("2") } }),
                rows: field("rows", "multiple", { items: field("row", "document", { fields: { "3": reference("3") } }) }),
                map: field("map", "keyValue", { items: field("entry", "document", { fields: { item: reference("item") } }) }),
            });
            serve([{ _hid: y, title: "y" }], numbered);
            const root: IValues = { _hid: id(), title: "root", doc: { "2": y }, rows: [{ "3": y }], map: { de: { item: y } } };

            const out = await byPath(root, ["doc.2", "rows.3", "map.item"], numbered);
            expect([typeof (out.doc as IValues)["2"], typeof ((out.rows as Array<IValues>)[0])["3"], typeof ((out.map as IValues).de as IValues).item]).toEqual(["object", "object", "object"]);
        });

        /** A widget type for fields of `forFieldsOf` and a widget of it whose template has `bytes` characters. */
        const addWidget = (records: Map<string, BaseCollection>, forFieldsOf: string, bytes = 200): string => {
            const widgetType = new HerpId("FieldWidgetType").toString();
            // The real FieldWidget and FieldWidgetType expose these values as properties.
            records.set(widgetType, Object.assign(new BaseCollection({ _hid: widgetType, name: "wt", forFieldsOf }, new Schema("FieldWidgetType")), { forFieldsOf }));
            const widget = new HerpId("FieldWidget").toString();
            records.set(widget, Object.assign(new BaseCollection({ _hid: widget, name: "w", widgetType, options: { template: "w".repeat(bytes) } }, new Schema("FieldWidget")), { widgetType }));
            return widget;
        };
        /** A field record of `fieldType` named `name`, with any further values. */
        const addField = (records: Map<string, BaseCollection>, fieldType: string, name: string, values: IValues = {}): string => {
            const hid = fieldId(fieldType);
            records.set(hid, fieldRecord({ _hid: hid, type: "field", bundle: BUNDLE, name, label: name, fieldType, optional: true, ...values }));
            return hid;
        };
        const addNode = (records: Map<string, BaseCollection>, values: IValues): string => {
            const hid = id();
            records.set(hid, new BaseCollection({ _hid: hid, title: "node", ...values }, nodeSchema));
            return hid;
        };
        /** The widgets placed as objects anywhere in `value`. */
        const placedWidgets = (value: unknown): number => {
            if (Array.isArray(value)) {
                return value.reduce<number>((sum, item) => sum + placedWidgets(item), 0);
            }
            if (value === null || typeof value !== "object") {
                return 0;
            }
            const own = ["defaultInputWidget", "defaultDisplayWidget"].filter((key) => typeof (value as IValues)[key] === "object" && (value as IValues)[key] !== null).length;
            return own + Object.values(value as IValues).reduce<number>((sum, child) => sum + placedWidgets(child), 0);
        };
        /** Whether a placed document field has its shape: its first sub-field an object. */
        const hasShape = (placed: unknown): boolean =>
            typeof placed === "object" && placed !== null && typeof ((placed as IValues).fields as IValues | undefined)?.s0 === "object";

        it("without maxLevel places a field's widgets at its first place only, and walks its shape again at every place", async () => {
            const records = new Map<string, BaseCollection>();
            const subs = Array.from({ length: 4 }, (_unused, index) => addField(records, "string", `s${index}`, { defaultInputWidget: addWidget(records, "Field__string") }));
            const address = addField(records, "document", "address", { fields: Object.fromEntries(subs.map((hid, index) => [`s${index}`, hid])) });
            // 40 documents of the root's own shape name the address twice; 40 records below a menu name it once.
            const keyed = Array.from({ length: 40 }, (_unused, index) => addField(records, "document", `keyed${index}`, { fields: { billing: address, shipping: address } }));
            const elsewhere = Array.from({ length: 40 }, () => addNode(records, { left: address }));
            const menu = addNode(records, { title: "menu", links: elsewhere });
            serveCollections(records);
            const out = await populateByLevel({ data: new BaseCollection({ _hid: id(), title: "entity-like root", links: keyed, right: menu }, nodeSchema) });

            // Every place of the address has its shape: 80 in the root's own shape, 40 below the menu.
            const inShape = (out.links as Array<IValues>).flatMap((document) => [(document.fields as IValues).billing, (document.fields as IValues).shipping]);
            expect(inShape.filter(hasShape)).toHaveLength(80);
            expect((((out.right as IValues).links) as Array<IValues>).filter((node) => hasShape(node.left))).toHaveLength(40);
            // Each sub-field's widget once, at its first place (480 before: at every place).
            expect(placedWidgets(out)).toBe(subs.length);
        });

        it("keeps a field's shape at a deeper maxLevel when its full walk again does not fit: 100 places of one document field", async () => {
            for (const variant of ["with a widget", "next to cheaper records named again"] as const) {
                const records = new Map<string, BaseCollection>();
                const subs = Array.from({ length: 5 }, (_unused, index) => addField(records, "string", `s${index}`));
                const document = addField(records, "document", "d", {
                    fields: Object.fromEntries(subs.map((hid, index) => [`s${index}`, hid])),
                    ...(variant === "with a widget" ? { defaultInputWidget: addWidget(records, "Field__document") } : {}),
                });
                const leaves = Array.from({ length: 4 }, () => addNode(records, { title: "leaf" }));
                const shared = addNode(records, { title: "shared", links: leaves });
                const parties = Array.from({ length: 100 }, () => addNode(records, { left: document, ...(variant === "with a widget" ? {} : { right: shared }) }));
                serveCollections(records);
                const root: IValues = { _hid: id(), title: "root", links: parties };
                const outs = new Map<number, IValues>();
                for (const level of [2, 3, 4]) {
                    outs.set(level, await populateByLevel({ maxLevel: level, data: new BaseCollection(structuredClone(root), nodeSchema) }));
                }

                for (const out of outs.values()) {
                    expect((out.links as Array<IValues>).filter((party) => hasShape(party.left))).toHaveLength(100);
                }
                // Before, at maxLevel 3 the 99 walks again of the field were refused and kept its sub-fields as hids.
                expect(missingIn(outs.get(3), outs.get(2))).toEqual([]);
                expect(missingIn(outs.get(4), outs.get(3))).toEqual([]);
            }
        });

        it("keeps a field's shape at a deeper maxLevel when its widget alone passes the byte budget", async () => {
            const records = new Map<string, BaseCollection>();
            const sub = addField(records, "string", "s0");
            const document = addField(records, "document", "d", { fields: { s0: sub }, defaultInputWidget: addWidget(records, "Field__document", REEXPANSION_BYTES + 100_000) });
            serveCollections(records);
            const root: IValues = { _hid: id(), title: "root", links: [document, document] };
            for (const level of [1, 2]) {
                const out = await populateByLevel({ maxLevel: level, data: new BaseCollection(structuredClone(root), nodeSchema) });
                expect((out.links as Array<IValues>).map(hasShape)).toEqual([true, true]);
            }
        });

        it("keeps a field's shape at a deeper maxLevel next to cheaper records named again on the same level", async () => {
            const records = new Map<string, BaseCollection>();
            // One walk again of the document places its 60 sub-fields.
            const subs = Array.from({ length: 60 }, (_unused, index) => addField(records, "string", `s${index}`));
            const document = addField(records, "document", "d", { fields: Object.fromEntries(subs.map((hid, index) => [`s${index}`, hid])) });
            // Ten records named twice, each naming 50 leaves: 500 records of expansions again, each cheaper than the document's 60.
            const shared = Array.from({ length: 10 }, () => addNode(records, { title: "shared", links: Array.from({ length: 50 }, () => addNode(records, { title: "leaf" })) }));
            serveCollections(records);
            const root: IValues = { _hid: id(), title: "root", links: [document, document, ...shared, ...shared] };
            for (const level of [1, 2]) {
                const out = await populateByLevel({ maxLevel: level, data: new BaseCollection(structuredClone(root), nodeSchema) });
                const second = (out.links as Array<IValues>)[1];
                expect(Object.values(second.fields as IValues).filter((value) => typeof value === "object")).toHaveLength(60);
            }
        });

        /** The level of the place at `path` (dotted, from missingIn): the populated records on its way, less one. */
        const levelAt = (out: unknown, path: string): number => {
            let cursor: unknown = out;
            let records = 0;
            for (const key of path.split(".").filter(Boolean)) {
                cursor = (cursor as IValues | undefined)?.[key];
                if (cursor !== null && typeof cursor === "object" && !Array.isArray(cursor) && typeof (cursor as IValues)._hid === "string") {
                    records += 1;
                }
            }
            return records - 1;
        };
        /** Whether a place at `path` is part of a field's shape: named by a field's `fields` or `items`. */
        const inFieldShape = (path: string): boolean => {
            const parts = path.split(".").filter(Boolean);
            return parts[parts.length - 1] === "items" || parts[parts.length - 2] === "fields";
        };

        it("keeps at a deeper maxLevel every record and widget a shallower one places within its levels, for random graphs with fields", async () => {
            const random = seeded(7);
            const pick = <T>(list: Array<T>): T => list[Math.floor(random() * list.length)];
            const notMonotonic: Array<string> = [];
            for (let graph = 0; graph < 120; graph += 1) {
                const records = new Map<string, BaseCollection>();
                // Fields first, each naming later ones (sometimes any, a cycle), some with widgets of any size.
                const fieldTypes = Array.from({ length: 3 + Math.floor(random() * 10) }, () => pick(["document", "document", "multiple", "string"]));
                const fieldHids = fieldTypes.map((fieldType) => fieldId(fieldType));
                fieldTypes.forEach((fieldType, index) => {
                    const later = fieldHids.slice(index + 1);
                    const target = (): string => (later.length > 0 && random() < 0.9 ? pick(later) : pick(fieldHids));
                    const values: IValues = { _hid: fieldHids[index], type: "field", bundle: BUNDLE, name: `f${index}`, label: `F ${index}`, fieldType, optional: true };
                    if (fieldType === "document") {
                        const width = random() < 0.15 ? 20 + Math.floor(random() * 50) : 1 + Math.floor(random() * 4);
                        values.fields = Object.fromEntries(Array.from({ length: width }, (_unused, key) => [`k${key}`, target()]));
                    }
                    if (fieldType === "multiple") {
                        values.items = target();
                    }
                    if (random() < 0.4) {
                        values.defaultInputWidget = addWidget(records, `Field__${fieldType}`, random() < 0.2 ? Math.floor(random() * 900_000) : 200);
                    }
                    records.set(fieldHids[index], fieldRecord(values));
                });
                const nodes = Array.from({ length: 3 + Math.floor(random() * 8) }, id);
                const anything = (): string => (random() < 0.6 ? pick(fieldHids) : pick(nodes));
                const valuesFor = (self: string): IValues => {
                    const values: IValues = { _hid: self, title: "t" };
                    for (const key of ["left", "right", "next"]) {
                        if (random() < 0.6) { values[key] = anything(); }
                    }
                    if (random() < 0.6) { values.links = Array.from({ length: Math.floor(random() * 80) }, anything); }
                    return values;
                };
                nodes.forEach((hid) => records.set(hid, new BaseCollection(valuesFor(hid), nodeSchema)));
                const root = valuesFor(id());

                serveCollections(records);
                const outs: Array<IValues> = [];
                for (const level of [1, 2, 3, 4, 5, 6]) {
                    outs.push(await populateByLevel({ maxLevel: level, data: new BaseCollection(structuredClone(root), nodeSchema) }));
                }
                for (let index = 0; index + 1 < outs.length; index += 1) {
                    // maxLevel index + 1 places records on the levels 0 to index; a field's shape goes on beyond.
                    // Below those levels a shape can keep fewer sub-fields at the deeper maxLevel: it shares the
                    // shape budget with the field places the records of the deeper level bring (known, accepted).
                    for (const path of missingIn(outs[index + 1], outs[index])) {
                        if (levelAt(outs[index], path) <= index || !inFieldShape(path)) {
                            notMonotonic.push(`graph ${graph}, maxLevel ${index + 1} to ${index + 2}: ${path}`);
                        }
                    }
                }
            }

            expect(notMonotonic).toEqual([]);
        }, 300000);
    });

    describe("a field's own shape", () => {
        const direction = expect.objectContaining({ _hid: KIND_DIRECTION, fieldType: "string", name: "direction" });
        const sortOf = (kind: IValues): IValues => ((((kind.fields as IValues).list as IValues).fields as IValues).sort as IValues);

        it("is walked to its end beyond maxLevel (the aiTasks column: kind.list.sort.direction)", async () => {
            serve([]);
            const out = await populate(record(ROOT, { left: KIND }), 3);
            const kind = out.left as IValues;

            expect((sortOf(kind).fields as IValues).direction).toEqual(direction);
            expect((sortOf(kind).fields as IValues).field).toEqual(expect.objectContaining({ _hid: KIND_SORT_FIELD }));
            expect(((kind.fields as IValues).search as IValues).fields).toEqual({ resultLimit: expect.objectContaining({ _hid: KIND_LIMIT }) });
        });

        it("is walked where the field itself sits at the last level", async () => {
            serve([record(X, { next: Y }), record(Y, { next: KIND })]);
            const out = await populate(record(ROOT, { left: X }), 3);
            const kind = ((out.left as IValues).next as IValues).next as IValues;

            expect(kind._hid).toBe(KIND);
            expect((sortOf(kind).fields as IValues).direction).toEqual(direction);
        });
    });

    describe("a field two fields of an entity share", () => {
        it("is expanded at both places, each its own copy, and the field itself is not written into", async () => {
            const entity = EntityService.getInstance().getEntityById(SHIPMENT);
            const first = await populateByLevel({ data: entity, exclude: [["bundle"]] });
            const fields = first.fields as Record<string, IValues>;
            const street = expect.objectContaining({ _hid: STREET, fieldType: "string", name: "street" });

            expect((fields.billing.fields as IValues).street).toEqual(street);
            expect((fields.shipping.fields as IValues).street).toEqual(street);
            expect(fields.shipping).not.toBe(fields.billing);
            expect(fields.shipping.fields).not.toBe(fields.billing.fields);
            expect((fields.shipping.fields as IValues).street).not.toBe((fields.billing.fields as IValues).street);

            // The live field keeps the hid of its sub-field (ContentService.init populated it at boot too).
            expect(FieldService.getInstance().getFieldById(ADDRESS)?.values.fields).toEqual({ street: STREET });
            expect(await populateByLevel({ data: entity, exclude: [["bundle"]] })).toEqual(first);
        });
    });
});
