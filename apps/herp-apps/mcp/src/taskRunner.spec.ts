import { describe, expect, it } from "@jest/globals";
import type HerpConnect from "herp-connect";
import type { IValues } from "herp-types";
import type { IAiTask, IAiTaskList } from "./taskRegistry.js";
import { MAX_POPULATE_PATHS } from "herp-types";
import { runGetTask, runListTask, runSearchTask } from "./taskRunner.js";

/**
 * @file Specs of what a task's tool does with its kind's settings: search hydrates and projects,
 * list takes only its whitelisted filters, sends them as text in the task's sort order and counts
 * every match, get stays on the task's entity, an output path populates its reference prefixes and
 * walks a list item by item, values are made readable for the model. The prefixes are filtered by
 * the target entity's field types (a keyValue's key is left out by its position, also one that
 * looks like a number), and a task needing more populate paths than one read takes
 * (MAX_POPULATE_PATHS from herp-types, as the core reads it) is refused before anything is read.
 */

const PREFIX = "Content__crm__customers.";

function task(overrides: Partial<IAiTask> = {}): IAiTask {
    return { _hid: "Content__mcp__aiTask.a", name: "find", kind: { search: {} }, targetBundle: "crm", targetEntity: "customers", ...overrides };
}

function setup(document: IValues = { _hid: `${PREFIX}1`, name: "Acme", city: "Ulm" }, hits: Array<{ _hid: string }> = [{ _hid: `${PREFIX}1` }], matches = 1) {
    const posts: Array<{ path: string; body: unknown }> = [];
    const gets: Array<{ id: string; query: unknown }> = [];
    const lists: Array<{ bundle: string; entity: string; params: { filter: string; limit: number; populate?: string[]; sort?: string } }> = [];
    const connector = {
        rest: {
            post: async (path: string, body: unknown) => {
                posts.push({ path, body });
                return { data: { hits, total: 7 } };
            },
        },
        content: {
            getRaw: async (id: string, query: unknown) => {
                gets.push({ id, query });
                return document;
            },
            listRaw: async (bundle: string, entity: string, params: { filter: string; limit: number }) => {
                lists.push({ bundle, entity, params });
                return { data: [document], length: matches };
            },
        },
    } as unknown as HerpConnect;
    return { connector, posts, gets, lists };
}

describe("runSearchTask", () => {

    it("searches the task's entity, hydrates the hits and projects them", async () => {
        const { connector, posts, gets } = setup();

        await expect(runSearchTask(connector, task({ outputFields: ["name"], populate: ["owner"] }), { resultLimit: 5 }, "acme"))
            .resolves.toEqual({ total: 7, results: [{ _hid: `${PREFIX}1`, name: "Acme" }] });

        expect(posts).toEqual([{ path: "/content/search", body: { q: "acme", types: ["crm/customers"], limit: 5 } }]);
        expect(gets).toEqual([{ id: `${PREFIX}1`, query: { populate: ["owner"] } }]);
    });

    it("asks for three hits by default and passes the whole document without output fields", async () => {
        const { connector, posts } = setup();

        await expect(runSearchTask(connector, task(), {}, "acme"))
            .resolves.toEqual({ total: 7, results: [{ _hid: `${PREFIX}1`, name: "Acme", city: "Ulm" }] });

        expect(posts[0].body).toMatchObject({ limit: 3 });
    });
});

describe("runListTask", () => {
    const LIST: IAiTaskList = { filterFields: ["number", "name", "active"] };
    const listTask = task({ kind: { list: LIST }, outputFields: ["name"] });

    it.each([
        ["no filter", {}],
        ["only empty values", { number: "", name: null, active: undefined }],
        ["only keys off the whitelist", { secret: "x" }],
    ])("refuses %s", async (_case, filters) => {
        const { connector, lists } = setup();

        await expect(runListTask(connector, listTask, LIST, filters)).rejects.toThrow("Provide at least one filter: number, name, active");

        expect(lists).toEqual([]);
    });

    it("sends only whitelisted keys, combined, leaving deleted rows out", async () => {
        const { connector, lists } = setup();

        await expect(runListTask(connector, listTask, LIST, { name: "Acme", active: true, secret: "x" }))
            .resolves.toEqual({ count: 1, total: 1, results: [{ _hid: `${PREFIX}1`, name: "Acme" }] });

        expect(lists[0]).toMatchObject({ bundle: "crm", entity: "customers", params: { limit: 3 } });
        expect(lists[0].params).not.toHaveProperty("sort");
        expect(JSON.parse(lists[0].params.filter)).toEqual({
            _hid: "",
            fields: { deleted: { $ne: true }, name: { $eq: "Acme" }, active: { $eq: "true" } },
        });
    });

    it.each([
        ["a numeric string", "4711"],
        ["a number", 4711],
    ])("sends %s as text, which the core converts to the field's type", async (_case, number) => {
        const { connector, lists } = setup();

        await runListTask(connector, listTask, LIST, { number });

        expect(JSON.parse(lists[0].params.filter).fields.number).toEqual({ $eq: "4711" });
    });

    it("passes the populate and the limit of the task", async () => {
        const { connector, lists } = setup();

        await runListTask(connector, task({ ...listTask, populate: ["owner"] }), { ...LIST, resultLimit: 9 }, { name: "Acme" });

        expect(lists[0].params).toMatchObject({ populate: ["owner"], limit: 9 });
    });

    it.each([
        ["descending", { field: "createdAt", direction: "desc" }, { createdAt: -1 }],
        ["ascending", { field: "position", direction: "asc" }, { position: 1 }],
        ["descending without a direction", { field: "createdAt" }, { createdAt: -1 }],
    ] as const)("sorts %s on the task's field", async (_case, sort, expected) => {
        const { connector, lists } = setup();

        await runListTask(connector, listTask, { ...LIST, sort }, { name: "Acme" });

        expect(JSON.parse(lists[0].params.sort ?? "")).toEqual(expected);
    });

    it.each([
        ["a direction alone", { direction: "asc" as const }],
        ["a blank field", { field: " " }],
    ])("leaves the order to the core for %s", async (_case, sort) => {
        const { connector, lists } = setup();

        await runListTask(connector, listTask, { ...LIST, sort }, { name: "Acme" });

        expect(lists[0].params).not.toHaveProperty("sort");
    });

    it("counts every match in total, not only the rows it returns", async () => {
        const { connector } = setup(undefined, undefined, 42);

        await expect(runListTask(connector, listTask, LIST, { name: "Acme" })).resolves.toMatchObject({ count: 1, total: 42 });
    });

    it("populates the prefixes of its output paths after the task's own populate", async () => {
        const { connector, lists } = setup();
        const outputFields = ["name", "owner._label", "positions.product.title", "manager"];

        await runListTask(connector, task({ ...listTask, outputFields, populate: ["manager"] }), LIST, { name: "Acme" });

        expect(lists[0].params.populate).toEqual(["manager", "owner", "positions", "positions.product"]);
    });

    it("drops item numbers from the prefixes it populates, as the core matches them", async () => {
        const { connector, lists } = setup();

        await runListTask(connector, task({ ...listTask, outputFields: ["positions.1.product.title"] }), LIST, { name: "Acme" });

        expect(lists[0].params.populate).toEqual(["positions", "positions.product"]);
    });
});

describe("the populate paths of a task", () => {
    /** The target entity's field types, as the registry hands them over. */
    const targetFields = { name: "string", owner: "reference", positions: "multiple", address: "document", map: "keyValue", amount: "number" };

    it("sends only the prefixes the target's fields do not rule out as a reference, each once", async () => {
        const { connector, lists } = setup();
        const outputFields = [
            "name", "owner._label", "owner.address.city", "positions.0.product.title", "positions.qty",
            "address.city", "address.country.name", "map.de.title", "map.de.owner.name", "amount.value", "tenant.name",
        ];

        await runListTask(connector, task({ kind: { list: { filterFields: ["name"] } }, outputFields, populate: ["owner", "manager"], targetFields }), { filterFields: ["name"] }, { name: "Acme" });

        // A document is no reference (address); nothing lies below a number (amount); a keyValue's key is
        // no part of a populate path (map); a field the entity does not list is kept (tenant).
        expect(lists[0].params.populate).toEqual(["owner", "manager", "owner.address", "positions", "positions.product", "address.country", "map", "map.owner", "tenant"]);
    });

    it("drops a keyValue's key by its position, also a key that looks like a number, and then the item numbers", async () => {
        const { connector, gets } = setup();
        const outputFields = ["map.7.owner.name", "budgets.2024.owner.name", "budgets.2024.lines.3.article.title"];

        await runGetTask(connector, task({ kind: { get: "hid" }, outputFields, targetFields: { map: "keyValue", budgets: "keyValue" } }), `${PREFIX}1`);

        // The key 7 and 2024 is no part of a populate path; the field below it (owner) is.
        expect((gets[0].query as { populate: Array<string> }).populate).toEqual(["map", "map.owner", "budgets", "budgets.owner", "budgets.lines", "budgets.lines.article"]);
    });

    /** A get task whose output paths cross `count` reference fields. */
    const crossing = (count: number): IAiTask => {
        const names = Array.from({ length: count }, (_unused, index) => `r${index + 1}`);
        return task({ kind: { get: "hid" }, outputFields: names.map((name) => `${name}.title`), targetFields: Object.fromEntries(names.map((name) => [name, "reference"])) });
    };

    it(`reads with ${MAX_POPULATE_PATHS} populate paths`, async () => {
        const { connector, gets } = setup();

        await runGetTask(connector, crossing(MAX_POPULATE_PATHS), `${PREFIX}1`);

        expect((gets[0].query as { populate: Array<string> }).populate).toHaveLength(MAX_POPULATE_PATHS);
    });

    it("refuses a task that needs more populate paths than one read takes, before it reads anything", async () => {
        const { connector, gets, lists, posts } = setup();
        const tooMany = MAX_POPULATE_PATHS + 1;
        const message = `This task needs ${tooMany} populate paths, but herp reads at most ${MAX_POPULATE_PATHS} in one request. Remove output fields that cross references, or populate paths.`;

        await expect(runGetTask(connector, crossing(tooMany), `${PREFIX}1`)).rejects.toThrow(message);
        await expect(runSearchTask(connector, crossing(tooMany), {}, "acme")).rejects.toThrow(message);
        await expect(runListTask(connector, crossing(tooMany), { filterFields: ["name"] }, { name: "Acme" })).rejects.toThrow(message);

        expect([gets, lists, posts]).toEqual([[], [], []]);
    });
});

describe("runGetTask", () => {

    it("reads a hid of the task's entity", async () => {
        const { connector, gets } = setup();

        await expect(runGetTask(connector, task({ outputFields: ["name"] }), `${PREFIX}6ae2050f6c5210f413053560`))
            .resolves.toEqual({ _hid: `${PREFIX}1`, name: "Acme" });

        expect(gets).toEqual([{ id: `${PREFIX}6ae2050f6c5210f413053560`, query: undefined }]);
    });

    it("populates the reference an output path crosses", async () => {
        const { connector, gets } = setup({ _hid: `${PREFIX}1`, customer: { _hid: "Content__crm__people.1", _label: "01234 - Acme" } });

        await expect(runGetTask(connector, task({ outputFields: ["customer._label"] }), `${PREFIX}1`))
            .resolves.toEqual({ _hid: `${PREFIX}1`, "customer._label": "01234 - Acme" });

        expect(gets).toEqual([{ id: `${PREFIX}1`, query: { populate: ["customer"] } }]);
    });

    it.each([
        ["a foreign entity", "Content__crm__orders.1"],
        ["a path in the suffix", `${PREFIX}x/schema/f`],
        ["a query in the suffix", `${PREFIX}x?populateByLevel=5`],
        ["a fragment in the suffix", `${PREFIX}x#y`],
        ["a dot in the suffix", `${PREFIX}x.y`],
        ["an empty suffix", PREFIX],
    ])("refuses %s, reading nothing", async (_case, hid) => {
        const { connector, gets } = setup();

        await expect(runGetTask(connector, task(), hid))
            .rejects.toThrow(`This tool only reads crm/customers documents (hid must start with "${PREFIX}").`);

        expect(gets).toEqual([]);
    });
});

describe("projection", () => {

    it("cuts long text at 4000 characters", async () => {
        const { connector } = setup({ _hid: `${PREFIX}1`, notes: "x".repeat(4001), short: "x".repeat(4000) });

        const projected = await runGetTask(connector, task({ outputFields: ["notes", "short"] }), `${PREFIX}1`);

        expect(projected.notes).toBe(`${"x".repeat(4000)} …[truncated]`);
        expect(projected.short).toBe("x".repeat(4000));
    });

    it("reduces a populated reference to its display name, in lists too, and walks a path", async () => {
        const { connector } = setup({
            _hid: `${PREFIX}1`,
            owner: { _hid: "Content__system__users.1", realName: "Ada", email: "ada@example.org" },
            tags: [{ _hid: "Content__crm__tags.1", label: "vip" }],
            address: { city: { name: "Ulm" } },
            plain: { a: 1 },
        });

        await expect(runGetTask(connector, task({ outputFields: ["owner", "tags", "address.city", "plain", "missing.path"] }), `${PREFIX}1`))
            .resolves.toEqual({ _hid: `${PREFIX}1`, owner: "Ada", tags: ["vip"], "address.city": "Ulm", plain: { a: 1 }, "missing.path": undefined });
    });

    it("walks a list item by item, one entry per item, and still picks an item by its number", async () => {
        const { connector } = setup({
            _hid: `${PREFIX}1`,
            positions: [
                { qty: 2, product: { _hid: "Content__crm__products.1", title: "Sign" } },
                { qty: 5 },
            ],
            empty: [],
        });

        await expect(runGetTask(connector, task({ outputFields: ["positions.product", "positions.qty", "positions.1.qty", "empty.qty"] }), `${PREFIX}1`))
            .resolves.toEqual({ _hid: `${PREFIX}1`, "positions.product": ["Sign", null], "positions.qty": [2, 5], "positions.1.qty": 5, "empty.qty": [] });
    });
});
