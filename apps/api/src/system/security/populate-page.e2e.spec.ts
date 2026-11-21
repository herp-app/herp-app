import type { FastifyInstance } from "fastify";
import type { IValues } from "../fields/BaseCollection.js";
import type { IAccount } from "../../../test/restHarness.js";
import TestSetup from "../../../test/TestSetup.js";
import { buildRestApp, hidOf, installViaRest, signedInject, useSameRealmStructuredClone } from "../../../test/restHarness.js";
import ContentResolver from "../../resolvers/ContentResolver.js";
import { REEXPANSION_BYTES } from "../schemas/SchemaUtils.js";

/**
 * @file A content list page shares one populate budget among its rows. The budgets for
 * expanding a record again (REEXPANSION_BUDGET, REEXPANSION_BYTES in SchemaUtils) hold per populate
 * run, and a list populates each row in its own run. Before, every row of a page spent the whole
 * budgets again, so a page of 20 invoices whose lines all name one article (and its 20 KB unit)
 * answered 20 MB instead of 2.3 MB. Now findContent gives each row its share (1 / rows), by level
 * and by path, while a single read keeps the whole budgets. The sizes in the comments are built
 * from the budget constant and checked.
 */

const BUNDLE = "Bundle.6aebb0254e97c17845efb29d";
const E = {
    unit: "Entity.6aebb0250eb9004273fd2ad9",
    article: "Entity.6aebb0255f6fd44dbb27a20e",
    position: "Entity.6aebb026ec6b70881701fb58",
    invoice: "Entity.6aebb02659645b3e181120f4",
};
const F = {
    title: "Field__string.6aebb026bb52b3d0222c57f2",
    note: "Field__string.6aebb026205b835ae0e0059c",
    unit: "Field__reference.6aebb026fb24c0663e89e6da",
    article: "Field__reference.6aebb0274ddbd0714a93c6ba",
    positionItem: "Field__reference.6aebb02784bafe346434c8f8",
    positions: "Field__multiple.6aebb0278ce3c9c2fd1e39f9",
};
/** The system fields every content entity carries (audit and soft delete). */
const SYSTEM_FIELDS = {
    createdBy: "Field__reference.6075957b7867c07d94d7c841",
    createdAt: "Field__date.6075958f7f15687dd627c75e",
    updatedBy: "Field__reference.607599f7fab2fd835017bd59",
    updatedAt: "Field__date.60759a42b274fe83b67b6671",
    deleted: "Field__boolean.60758af6c22ee9738dd0898f",
};
/** The invoices of the page, the lines of each, and the size of the unit's note. */
const ROWS = 10;
const LINES = 20;
const UNIT_CHARS = 15_000;

const field = (hid: string, name: string, fieldType: string, extra: Record<string, unknown> = {}): IValues =>
    ({ _hid: hid, type: "field", bundle: BUNDLE, name, label: name, fieldType, optional: true, ...extra });
const referenceTo = (entity: string) => ({ reference: { type: `Content__page__${entity}` } });

const CONFIGURATIONS: Array<IValues> = [
    { _hid: BUNDLE, type: "bundle", name: "page", label: "Page" },
    field(F.title, "title", "string"),
    field(F.note, "note", "string"),
    field(F.unit, "unit", "reference", referenceTo("unit")),
    field(F.article, "article", "reference", referenceTo("article")),
    field(F.positionItem, "position", "reference", referenceTo("position")),
    field(F.positions, "positions", "multiple", { items: F.positionItem }),
    { _hid: E.unit, type: "entity", bundle: BUNDLE, name: "unit", label: "Unit", fields: { ...SYSTEM_FIELDS, title: F.title, note: F.note } },
    { _hid: E.article, type: "entity", bundle: BUNDLE, name: "article", label: "Article", fields: { ...SYSTEM_FIELDS, title: F.title, unit: F.unit } },
    { _hid: E.position, type: "entity", bundle: BUNDLE, name: "position", label: "Position", fields: { ...SYSTEM_FIELDS, title: F.title, article: F.article } },
    { _hid: E.invoice, type: "entity", bundle: BUNDLE, name: "invoice", label: "Invoice", fields: { ...SYSTEM_FIELDS, title: F.title, positions: F.positions } },
];

/** How many lines of an invoice carry the article's unit populated. */
function linesWithUnit(invoice: IValues | undefined): number {
    const listed = invoice?.positions;
    const positions: Array<unknown> = Array.isArray(listed) ? listed : [];
    return positions.filter((position) => {
        const article = (position as IValues | null)?.article;
        return article !== null && typeof article === "object" && typeof (article as IValues).unit === "object" && (article as IValues).unit !== null;
    }).length;
}

describe("Populate on a content list page: the rows share one budget", () => {
    const test = new TestSetup();
    let app: FastifyInstance;
    let admin: IAccount;
    let invoiceHid = "";

    for (const configuration of CONFIGURATIONS) {
        test.addConfiguration(configuration);
    }

    useSameRealmStructuredClone();

    async function create(entity: string, payload: Record<string, unknown>): Promise<string> {
        const created = await signedInject(app, admin.key, "POST", `/api/content/page/${entity}`, payload);
        expect({ entity, status: created.statusCode }).toEqual({ entity, status: 200 });
        return hidOf(created.json<IValues>()._hid);
    }

    beforeAll(async () => {
        await test.enableMongoAdapter();
        await test.beforeAll();
        ContentResolver.getInstance();
        app = await buildRestApp();
        ({ admin } = await installViaRest(app));

        const unit = await create("unit", { title: "hour", note: "n".repeat(UNIT_CHARS) });
        const article = await create("article", { title: "Service hour", unit });
        for (let row = 0; row < ROWS; row += 1) {
            const positions: Array<string> = [];
            for (let line = 0; line < LINES; line += 1) {
                positions.push(await create("position", { title: `Line ${line}`, article }));
            }
            invoiceHid = await create("invoice", { title: `Timesheet ${row}`, positions });
        }
    }, 600000);

    afterAll(async () => {
        await app?.close();
        await test.afterAll();
    });

    /** The single read of one invoice and the list page of all of them, with the given query. */
    async function read(query: string): Promise<{ single: IValues; rows: Array<IValues> }> {
        const single = await signedInject(app, admin.key, "GET", `/api/content/page/invoice/${invoiceHid}?${query}`);
        const list = await signedInject(app, admin.key, "GET", `/api/content/page/invoice?limit=${ROWS}&${query}`);
        expect([single.statusCode, list.statusCode]).toEqual([200, 200]);
        return { single: single.json<IValues>(), rows: list.json<{ data: Array<IValues> }>().data };
    }

    it("expands the article again at every line of a single read, and on a page only at the first line of each row (by level)", async () => {
        const { single, rows } = await read("populateLevel=3");
        // Placing the unit again at the other lines takes more than (LINES - 1) x UNIT_CHARS bytes
        // (285 KB): far less than the whole byte budget, more than a row's share of it (200 KB).
        const again = (LINES - 1) * UNIT_CHARS;
        expect([again < REEXPANSION_BYTES / 2, again > REEXPANSION_BYTES / ROWS]).toEqual([true, true]);

        // The single read has the whole budgets: the unit is placed again at every line.
        expect(linesWithUnit(single)).toBe(LINES);
        // Each row of the page has 1 / ROWS of them: the unit stays at its first line.
        expect(rows).toHaveLength(ROWS);
        expect(rows.map(linesWithUnit)).toEqual(Array.from({ length: ROWS }, () => 1));
    });

    it("does the same by path", async () => {
        const { single, rows } = await read("populate=positions&populate=positions.article&populate=positions.article.unit");

        expect(linesWithUnit(single)).toBe(LINES);
        expect(rows.map(linesWithUnit)).toEqual(Array.from({ length: ROWS }, () => 1));
    });
});
