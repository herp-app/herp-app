import { jest } from "@jest/globals";
import type { ICounterState } from "herp-types";
import * as Fs from "node:fs";
import * as Os from "node:os";
import * as Path from "node:path";
import TestSetup from "../../../test/TestSetup.js";
import MongoAdapter from "../../adapters/MongoAdapter.js";
import ConfigurationDAO from "../configurations/ConfigurationDAO.js";
import SystemLogMessageService from "../systemLogMessages/SystemLogMessageService.js";
import ContentService from "../content/ContentService.js";
import type ContentSchema from "../content/ContentSchema.js";
import Schema from "../schemas/Schema.js";
import FileAdapter from "../../adapters/FileAdapter.js";
import { ensureConfig, removeConfig } from "../configTypes/configTypeOperations.js";
import CounterService, { COUNTER_COLLECTION } from "./CounterService.js";
import { counterConfigType } from "./counter.configType.js";
import { importLegacyIndexes, reportLegacyResets } from "./legacyIndexImport.js";

/**
 * @file Tests of CounterService against a real (in-memory) Mongo: atomic draws across concurrent
 * callers, period rollover and adoption, start values, compare-and-swap release, the compaction
 * of weight counters and the one-time import of a former indexes.yml. It also checks that
 * CounterService reads a definition written by `ensureCounter` (counter as a migration type) until
 * `removeCounter` soft-deletes it. The names in use are only the counters with state, not a bare
 * definition that never drew. A scoped counter (`<name>:<value>…`) takes the definition of its
 * base name, is listed under it, offers only the base name to the picker and is reset with it.
 */

describe("CounterService", () => {
    const test = new TestSetup();
    const counters = CounterService.getInstance();
    const state = (name: string) => MongoAdapter.getInstance().getNativeDb()
        .collection<ICounterState>(COUNTER_COLLECTION).findOne({ _id: name });

    /** Puts a counter definition into the configuration snapshot the service reads. */
    const define = (definition: Record<string, unknown>) => {
        test.configurations.push({ type: "counter", bundle: "Bundle.60225c7f7b6d3248e45a5f00", _hid: `Counter.${definition.name}`, ...definition });
    };

    let log: jest.SpiedFunction<SystemLogMessageService["log"]>;

    beforeAll(async () => {
        test.disableSystemConfigurations();
        await test.enableMongoAdapter();
        await test.beforeAll();
        log = jest.spyOn(SystemLogMessageService.getInstance(), "log")
            .mockImplementation((entry) => ({ id: "test", category: "data", ...entry }) as ReturnType<SystemLogMessageService["log"]>);
    });
    afterAll(async () => { await test.afterAll(); });
    afterEach(async () => {
        test.configurations.length = 0;
        await test.afterEach();
    });

    it("hands out distinct consecutive values to concurrent callers", async () => {
        const values = await Promise.all(Array.from({ length: 200 }, () => counters.next("orderNumber")));

        expect(values.map((draw) => draw.value).sort((a, b) => a - b)).toEqual(Array.from({ length: 200 }, (_, index) => index + 1));
        expect(await counters.peek("orderNumber")).toBe(200);
    });

    it("starts a new counter at its definition's start, and start never lowers a stored value", async () => {
        define({ name: "customerNumber", start: 10000 });

        expect((await counters.next("customerNumber")).value).toBe(10000);
        expect((await counters.next("customerNumber")).value).toBe(10001);

        await counters.set("customerNumber", 50);
        expect((await counters.next("customerNumber")).value).toBe(51);
    });

    it("starts again at 1 when the period changes", async () => {
        define({ name: "inquiryNumber", period: "week" });
        const sunday = new Date("2026-11-01T12:00:00");
        const monday = new Date("2026-11-02T08:00:00");

        await counters.next("inquiryNumber", sunday);
        const second = await counters.next("inquiryNumber", sunday);
        const first = await counters.next("inquiryNumber", monday);

        expect(second).toEqual({ name: "inquiryNumber", value: 2, periodKey: "2026-W44" });
        expect(first).toEqual({ name: "inquiryNumber", value: 1, periodKey: "2026-W45" });
    });

    it("adopts the period of a counter that had none instead of resetting it", async () => {
        await counters.set("orderNumber", 57);
        define({ name: "orderNumber", period: "week" });

        const draw = await counters.next("orderNumber", new Date("2026-11-04T09:00:00"));

        expect(draw).toEqual({ name: "orderNumber", value: 58, periodKey: "2026-W45" });
    });

    it("leaves the period alone while no definition is loaded", async () => {
        define({ name: "inquiryNumber", period: "week" });
        await counters.next("inquiryNumber", new Date("2026-11-02T08:00:00"));
        test.configurations.length = 0; // boot migrations run before the configurations load

        const draw = await counters.next("inquiryNumber", new Date("2026-11-09T08:00:00"));

        expect(draw).toEqual({ name: "inquiryNumber", value: 2, periodKey: "2026-W45" });
    });

    it("gives back the latest value only", async () => {
        const first = await counters.next("productSku");
        const second = await counters.next("productSku");

        expect(await counters.release(first)).toBe(false); // someone drew after it — the gap stays
        expect(await counters.release(second)).toBe(true);
        expect((await counters.next("productSku")).value).toBe(2);
    });

    it("raises a counter but never lowers it", async () => {
        await counters.set("machineNumber", 100);

        expect(await counters.raise("machineNumber", 80)).toBe(100);
        expect(await counters.raise("machineNumber", 120)).toBe(120);
    });

    it("lists state joined with definitions, defined-only counters included", async () => {
        define({ name: "viewOrdersUserListWeight", kind: "weight", label: "Orders weight" });
        await counters.next("orderNumber");

        const listed = await counters.list();

        expect(listed.map((counter) => [counter.name, counter.value, counter.kind])).toEqual([
            ["orderNumber", 1, "serial"],
            ["viewOrdersUserListWeight", 0, "weight"],
        ]);
    });

    it("reads a definition ensureCounter wrote, and none once removeCounter soft-deleted it", async () => {
        const root = await Fs.promises.mkdtemp(Path.join(Os.tmpdir(), "herp-counter-migration-"));
        const ctx = { configurationsPath: root, fileAdapter: FileAdapter.getInstance() };
        const params = { name: "inquiryNumber", bundle: "masterdata", bundleHid: "Bundle.60225c7f7b6d3248e45a5f00", label: "Inquiry number", period: "week", start: 5 };
        /** The tree's counters as ConfigurationDAO loads them: soft-deleted documents left out. */
        const load = async () => {
            const files = await FileAdapter.getInstance().readFilesInDirectory<Record<string, unknown>>(root, ["yml"], true);
            test.configurations.length = 0;
            test.configurations.push(...files.map((file) => file.data).filter((data) => data?.type === "counter" && data.deleted !== true) as Array<Record<string, unknown>>);
        };
        try {
            await ensureConfig(ctx, counterConfigType, params);
            await load();
            expect(await counters.getDefinition("inquiryNumber")).toMatchObject({ type: "counter", name: "inquiryNumber", label: "Inquiry number", period: "week", start: 5 });
            expect(await counters.next("inquiryNumber", new Date("2026-11-02T08:00:00"))).toEqual({ name: "inquiryNumber", value: 5, periodKey: "2026-W45" });

            await removeConfig(ctx, counterConfigType, params);
            await load();
            expect(await counters.getDefinition("inquiryNumber")).toBeUndefined();
        } finally {
            await Fs.promises.rm(root, { recursive: true, force: true });
        }
    });

    it("names the counters with state — drawn, set or raised — and not a definition that never drew", async () => {
        define({ name: "customerNumber", start: 10000 });
        expect(await counters.namesInUse()).toEqual(new Set());

        await counters.next("orderNumber");
        await counters.set("productSku", 5000);
        await counters.raise("machineNumber", 3);

        expect(await counters.namesInUse()).toEqual(new Set(["orderNumber", "productSku", "machineNumber"]));
    });

    it("ignores an invalid definition", async () => {
        define({ name: "orderNumber", period: "fortnight" });

        expect(await counters.getDefinition("orderNumber")).toBeUndefined();
    });

    it("ignores a definition whose name holds a colon, the separator of a scoped counter", async () => {
        define({ name: "productSku:10", start: 5 });

        expect(await counters.getDefinition("productSku:10")).toBeUndefined();
    });

    describe("scoped counters (`<name>:<value>…`)", () => {
        it("take the definition of their base name", async () => {
            define({ name: "productSku", start: 1000, period: "year" });

            expect(await counters.getDefinition("productSku:10:00")).toMatchObject({ name: "productSku", start: 1000 });
            expect(await counters.next("productSku:10:00", new Date("2026-12-09T10:00:00"))).toEqual({ name: "productSku:10:00", value: 1000, periodKey: "2026" });
            expect((await counters.next("productSku:20:12")).value).toBe(1000);
        });

        it("offer only their base name to the pill picker, and count as a base name in use", async () => {
            await counters.next("productSku:10:00");
            await counters.next("orderNumber");

            expect(counters.getNames()).toEqual(expect.arrayContaining(["productSku", "orderNumber"]));
            expect(counters.getNames()).not.toContain("productSku:10:00");
            expect(await counters.namesInUse()).toEqual(new Set(["productSku:10:00", "productSku", "orderNumber"]));
        });

        it("are listed under their base name", async () => {
            define({ name: "productSku", label: "Variant number" });
            await counters.set("productSku", 3);
            await counters.set("productSku:20:12", 7);
            await counters.set("productSku:10:00", 4);
            await counters.next("machineNumber:A");

            const listed = await counters.list();

            expect(listed.map((counter) => [counter.name, counter.value, counter.scopes?.map((scope) => [scope.name, scope.value, scope.label])])).toEqual([
                ["machineNumber", 0, [["machineNumber:A", 1, undefined]]],
                ["productSku", 3, [["productSku:10:00", 4, "Variant number"], ["productSku:20:12", 7, "Variant number"]]],
            ]);
        });

        it("are found by their own name, as is a base counter", async () => {
            await counters.set("productSku", 3);
            await counters.set("productSku:10:00", 4);

            expect((await counters.info("productSku:10:00"))?.value).toBe(4);
            expect((await counters.info("productSku"))?.value).toBe(3);
            expect(await counters.info("productSku:99:99")).toBeUndefined();
        });

        it("start again at 1 with their base counter, other counters keep counting", async () => {
            await counters.set("productSku", 50);
            await counters.set("productSku:10:00", 12);
            await counters.set("productSku:20:12", 3);
            await counters.set("productSkuOther", 9);

            expect(await counters.resetScope("productSku")).toBe(3);

            expect((await counters.next("productSku:10:00")).value).toBe(1);
            expect(await counters.peek("productSku:20:12")).toBe(0);
            expect(await counters.peek("productSku")).toBe(0);
            expect(await counters.peek("productSkuOther")).toBe(9);
        });

        it("hand data migrations the name of a scoped counter", () => {
            expect(counters.scriptApi().scopedName("productSku", ["10", "00"])).toBe("productSku:10:00");
        });
    });

    describe("compaction of a weight counter", () => {
        const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
        const COLLECTION = "ordermanagement__order";

        /** An entity schema with a kanban weight and an order number, as the content registry holds it. */
        const orderSchema = (weightDefault: string, serialFormat = "A-{{index(orderNumber;3)}}") => {
            const schema = new Schema("Content__ordermanagement__order", { generateHid: false }).load({
                weight: { type: "field", name: "weight", bundle: BUNDLE, fieldType: "number", label: "Weight", defaultValue: weightDefault },
                number: { type: "field", name: "number", bundle: BUNDLE, fieldType: "serial", label: "Number", format: serialFormat },
            } as unknown as Parameters<Schema["load"]>[0]);
            return schema as unknown as ContentSchema;
        };
        const collection = () => MongoAdapter.getInstance().getNativeDb().collection<{ _id: string; weight?: number; createdAt?: Date }>(COLLECTION);

        beforeEach(async () => {
            jest.spyOn(ContentService.getInstance(), "getCollectionName").mockReturnValue(COLLECTION);
            await collection().createIndex({ weight: 1 }, { unique: true, partialFilterExpression: { weight: { $type: "number" } } });
        });

        it("renumbers densely in the current order, records without a weight first, and lowers the counter", async () => {
            jest.spyOn(ContentService.getInstance(), "getContentSchemas").mockReturnValue([orderSchema("{{index(viewOrdersUserListWeight)}}")]);
            define({ name: "viewOrdersUserListWeight", kind: "weight" });
            await counters.set("viewOrdersUserListWeight", 414459);
            await collection().insertMany([
                { _id: "a", weight: 414000, createdAt: new Date("2026-01-01") },
                { _id: "b", weight: 3, createdAt: new Date("2026-01-02") },
                { _id: "c", createdAt: new Date("2026-01-04") },
                { _id: "d", weight: 2, createdAt: new Date("2026-01-03") },
                { _id: "e", createdAt: new Date("2026-01-03") },
                { _id: "f", weight: 999999999999999, createdAt: new Date("2026-01-05") }, // parking leftover
            ]);

            const result = await counters.compact("viewOrdersUserListWeight");

            const weights = Object.fromEntries((await collection().find({}).toArray()).map((record) => [record._id, record.weight]));
            expect(weights).toEqual({ e: 1, c: 2, d: 3, b: 4, a: 5, f: 6 });
            expect(result).toEqual({ name: "viewOrdersUserListWeight", before: 414459, after: 6, targets: [{ collection: COLLECTION, path: "weight", records: 6 }] });
            expect((await counters.next("viewOrdersUserListWeight")).value).toBe(7);
        });

        it("refuses a counter without kind: weight", async () => {
            jest.spyOn(ContentService.getInstance(), "getContentSchemas").mockReturnValue([orderSchema("{{index(viewOrdersUserListWeight)}}")]);

            await expect(counters.compact("viewOrdersUserListWeight")).rejects.toThrow(/no weight counter/);
        });

        it("refuses a counter a serial format draws from, even when it is marked as weight", async () => {
            jest.spyOn(ContentService.getInstance(), "getContentSchemas").mockReturnValue([orderSchema("{{index(orderNumber)}}")]);
            define({ name: "orderNumber", kind: "weight" });

            await expect(counters.compact("orderNumber")).rejects.toThrow(/serial field/);
        });
    });

    describe("import of a former indexes.yml", () => {
        let directory: string;

        beforeEach(() => {
            directory = Fs.mkdtempSync(Path.join(Os.tmpdir(), "herp-counters-"));
            jest.spyOn(ConfigurationDAO.getInstance(), "configurationDir", "get").mockReturnValue(directory);
        });
        afterEach(() => { Fs.rmSync(directory, { recursive: true, force: true }); });

        it("moves the values into the database without lowering any, then renames the file", async () => {
            await counters.set("productSku", 5000);
            Fs.writeFileSync(Path.join(directory, "indexes.yml"), [
                "productSku:", "  name: productSku", "  value: 3758",
                "orderNumber:", "  name: orderNumber", "  value: 12", "  reset: 0 0 * * 1",
                "",
            ].join("\n"));

            const resets = await importLegacyIndexes();

            expect(await counters.peek("productSku")).toBe(5000);
            expect(await counters.peek("orderNumber")).toBe(12);
            expect((await state("orderNumber"))?.periodKey).toMatch(/^\d{4}-W\d{2}$/);
            expect(resets).toEqual([{ name: "orderNumber", reset: "0 0 * * 1", period: "week" }]);
            expect(Fs.existsSync(Path.join(directory, "indexes.yml"))).toBe(false);
            expect(Fs.existsSync(Path.join(directory, "indexes.yml.imported"))).toBe(true);
            // a second boot finds nothing to import
            expect(await importLegacyIndexes()).toEqual([]);
        });

        it("reports a former reset that no definition carries over", async () => {
            log.mockClear();

            await reportLegacyResets([{ name: "orderNumber", reset: "0 0 * * 1", period: "week" }]);
            expect(log).toHaveBeenCalledWith(expect.objectContaining({ variant: "error", message: expect.stringContaining("counters/orderNumber.counter.yml") }));

            log.mockClear();
            define({ name: "orderNumber", period: "week" });
            await reportLegacyResets([{ name: "orderNumber", reset: "0 0 * * 1", period: "week" }]);
            expect(log).not.toHaveBeenCalled();
        });
    });
});
