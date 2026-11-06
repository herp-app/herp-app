import { hidType } from "herp-types";
import type { IReportSink } from "../sync/RunReport.js";
import type { TransformContext } from "./index.js";
import transform from "./index.js";
import addStrings from "./addStrings.js";
import { ValueFunctions } from "./valueFnc.js";
import InMemoryAdapter from "../adapter/InMemoryAdapter.js";
import { InMemoryHerpClient } from "../sync/InMemoryHerpClient.js";

/**
 * @file Covers the value transformers addStrings, toDataType, customFunction, resolve,
 * resolveMultiple, measure and rtfToText. They run against an in-memory adapter and an in-memory
 * herp client.
 */

function makeCtx(overrides: Partial<TransformContext> = {}): TransformContext {
    return {
        direction: "toHerp",
        adapter: new InMemoryAdapter(),
        herp: new InMemoryHerpClient(),
        valueFns: ValueFunctions.fromObject({}),
        mandatory: false,
        ...overrides,
    };
}

describe("addStrings", () => {
    it("appends with prefix and suffix", () => {
        expect(
            addStrings(
                { type: "addStrings", direction: "toHerp", prefix: "[", suffix: "]" },
                "x",
            ),
        ).toBe("[x]");
    });

    it("appends after the previous value by default", () => {
        expect(
            addStrings({ type: "addStrings", direction: "toHerp", prefix: "/" }, "456", "123"),
        ).toBe("123/456");
    });

    it("prepends when mode is prepend", () => {
        expect(
            addStrings(
                { type: "addStrings", direction: "toHerp", suffix: "-", mode: "prepend" },
                "abc",
                "rest",
            ),
        ).toBe("abc-rest");
    });

    it("coerces a numeric middle column and keeps the chain", () => {
        // phone assembled from three columns where the middle one is a
        // Firebird NUMERIC — the chain must not collapse to the bare number
        const prefix = addStrings({ type: "addStrings", direction: "toHerp", suffix: "/" }, "0521");
        const withLocal = addStrings({ type: "addStrings", direction: "toHerp" }, 12345, prefix);
        expect(withLocal).toBe("0521/12345");
        const withExtension = addStrings(
            { type: "addStrings", direction: "toHerp", prefix: " - " },
            7,
            withLocal,
        );
        expect(withExtension).toBe("0521/12345 - 7");
    });

    it("transform() dispatches non-string scalars to addStrings (regression: string-only guard)", async () => {
        const result = await transform(
            { type: "addStrings", direction: "toHerp" },
            makeCtx(),
            12345,
            "0521/",
        );
        expect(result).toBe("0521/12345");
    });

    it("skips null/undefined so the caller keeps the accumulated value", () => {
        expect(
            addStrings({ type: "addStrings", direction: "toHerp", prefix: "/" }, null, "0521"),
        ).toBeNull();
        expect(
            addStrings({ type: "addStrings", direction: "toHerp", prefix: "/" }, undefined, "0521"),
        ).toBeUndefined();
    });

    it("passes non-scalar values through unchanged", () => {
        const obj = { some: "object" };
        expect(addStrings({ type: "addStrings", direction: "toHerp" }, obj, "before")).toBe(obj);
    });
});

describe("toDataType", () => {
    it("casts strings to numbers", async () => {
        const result = await transform(
            { type: "toDataType", direction: "toHerp", dataType: "number" },
            makeCtx(),
            "42",
        );
        expect(result).toBe(42);
    });

    it("returns 0 instead of skipping for numeric 0", async () => {
        const result = await transform(
            { type: "toDataType", direction: "toHerp", dataType: "number" },
            makeCtx(),
            0,
        );
        expect(result).toBe(0);
    });

    it("returns undefined for NaN", async () => {
        const result = await transform(
            { type: "toDataType", direction: "toHerp", dataType: "number" },
            makeCtx(),
            "not a number",
        );
        expect(result).toBeUndefined();
    });
});

describe("customFunction", () => {
    it("invokes the registered fn and returns its value", async () => {
        const vf = ValueFunctions.fromObject({
            shout: (v: unknown) => String(v).toUpperCase(),
        });
        const result = await transform(
            {
                type: "customFunction",
                direction: "toHerp",
                toHerp: { valueFnc: "shout" },
            },
            makeCtx({ valueFns: vf }),
            "hello",
        );
        expect(result).toBe("HELLO");
    });

    it("falls back when the fn name is unknown", async () => {
        const vf = ValueFunctions.fromObject({});
        const result = await transform(
            {
                type: "customFunction",
                direction: "toHerp",
                toHerp: { valueFnc: "missing", fallBackValue: "fb" },
            },
            makeCtx({ valueFns: vf }),
            "hello",
        );
        expect(result).toBe("fb");
    });
});

describe("resolve", () => {
    it("looks up a herp _hid by field value", async () => {
        const herp = new InMemoryHerpClient([
            { bundle: "masterdata", entity: "taxes", values: { value: 0.19 } },
            { bundle: "masterdata", entity: "taxes", values: { value: 0.07 } },
        ]);
        const result = await transform(
            {
                type: "resolve",
                direction: "toHerp",
                toHerp: { entity: "masterdata__taxes", fieldName: "value" },
            },
            makeCtx({ herp }),
            0.19,
        );
        expect(typeof result).toBe("string");
        expect(hidType(String(result))).toBe("Content__masterdata__taxes");
    });

    it("falls back when no row matches", async () => {
        const herp = new InMemoryHerpClient([
            { bundle: "masterdata", entity: "taxes", values: { value: 0.19 } },
        ]);
        const result = await transform(
            {
                type: "resolve",
                direction: "toHerp",
                toHerp: {
                    entity: "masterdata__taxes",
                    fieldName: "value",
                    fallBackValue: "Content__masterdata__taxes.fallback",
                },
            },
            makeCtx({ herp }),
            0.99,
        );
        expect(result).toBe("Content__masterdata__taxes.fallback");
    });

    it("resolves toTable: looks up a source-table id by herp _hid", async () => {
        const herp = new InMemoryHerpClient([
            { bundle: "masterdata", entity: "taxes", values: { value: 0.19 } },
        ]);
        const [doc] = herp.all("masterdata", "taxes");

        const adapter = new InMemoryAdapter();
        adapter.lookupImpl = (_q, params) => {
            if (params.value === 0.19) return [{ ID: 5 }];
            return [];
        };

        const result = await transform(
            {
                type: "resolve",
                direction: "toTable",
                toTable: {
                    lookupQuery: "SELECT ID FROM V_BMWST WHERE PROZENT = %value%",
                    columnName: "ID",
                    herpField: "value",
                    fallBackValue: -1,
                },
            },
            makeCtx({ direction: "toTable", adapter, herp }),
            doc._hid,
        );
        expect(result).toBe(5);
    });
});

describe("resolveMultiple (toTable)", () => {
    function buildAddressFixture() {
        const herp = new InMemoryHerpClient([
            { bundle: "masterdata", entity: "addresses", values: { externalId: 10 } },
            { bundle: "masterdata", entity: "addresses", values: { externalId: 20 } },
        ]);
        const [a, b] = herp.all("masterdata", "addresses");
        const adapter = new InMemoryAdapter();
        adapter.lookupImpl = (_q, params) => {
            if (params.value === 10) return [{ ID: 100 }];
            if (params.value === 20) return [{ ID: 200 }];
            return [];
        };
        return { herp, adapter, hids: [a._hid, b._hid] };
    }

    it("dereferences each hid and joins with the default ',' (never a JS array)", async () => {
        const { herp, adapter, hids } = buildAddressFixture();
        const result = await transform(
            {
                type: "resolveMultiple",
                direction: "toTable",
                toTable: {
                    lookupQuery: "SELECT ID FROM ADDR WHERE EXT = %value%",
                    columnName: "ID",
                    herpField: "externalId",
                },
            },
            makeCtx({ direction: "toTable", adapter, herp }),
            hids,
        );
        // The result flows into a scalar SQL bind / CSV cell — without an
        // explicit `join` it must still be one string, not an array.
        expect(result).toBe("100,200");
    });

    it("joins with the configured separator when join is set", async () => {
        const { herp, adapter, hids } = buildAddressFixture();
        const result = await transform(
            {
                type: "resolveMultiple",
                direction: "toTable",
                toTable: {
                    lookupQuery: "SELECT ID FROM ADDR WHERE EXT = %value%",
                    columnName: "ID",
                    herpField: "externalId",
                    join: ";",
                },
            },
            makeCtx({ direction: "toTable", adapter, herp }),
            hids,
        );
        expect(result).toBe("100;200");
    });

    it("dereferences repeated hids only once per call", async () => {
        const { herp, adapter, hids } = buildAddressFixture();
        let getCalls = 0;
        const origGet = herp.get.bind(herp);
        herp.get = async (hid: string) => {
            getCalls++;
            return origGet(hid);
        };
        const result = await transform(
            {
                type: "resolveMultiple",
                direction: "toTable",
                toTable: {
                    lookupQuery: "SELECT ID FROM ADDR WHERE EXT = %value%",
                    columnName: "ID",
                    herpField: "externalId",
                },
            },
            makeCtx({ direction: "toTable", adapter, herp }),
            [hids[0], hids[0], hids[1]],
        );
        expect(result).toBe("100,100,200");
        expect(getCalls).toBe(2);
    });

    it("falls back when nothing resolves", async () => {
        const { herp, hids } = buildAddressFixture();
        const adapter = new InMemoryAdapter(); // default lookupImpl → []
        const result = await transform(
            {
                type: "resolveMultiple",
                direction: "toTable",
                toTable: {
                    lookupQuery: "SELECT ID FROM ADDR WHERE EXT = %value%",
                    columnName: "ID",
                    herpField: "externalId",
                    fallBackValue: -1,
                },
            },
            makeCtx({ direction: "toTable", adapter, herp }),
            hids,
        );
        expect(result).toBe(-1);
    });
});

describe("measure", () => {
    interface ReportRow {
        kind: string;
        field?: string;
        value?: unknown;
        message: string;
    }

    function makeSink(): { entries: ReportRow[]; sink: IReportSink } {
        const entries: ReportRow[] = [];
        return { entries, sink: { add: (e) => entries.push(e) } };
    }

    it("toHerp with a fixed unit builds {amount, unit} (no baseAmount)", async () => {
        const result = await transform(
            { type: "measure", direction: "both", unit: "piece" },
            makeCtx(),
            "5",
        );
        expect(result).toEqual({ amount: 5, unit: "piece" });
    });

    it("toHerp maps the external unit key from the unitColumn through unitMap", async () => {
        const result = await transform(
            {
                type: "measure",
                direction: "both",
                unitColumn: "UNIT_KEY",
                unitMap: { Stk: "piece", KG: "kilogram" },
            },
            makeCtx(),
            2.5,
            undefined,
            { QTY: 2.5, UNIT_KEY: "KG" },
        );
        expect(result).toEqual({ amount: 2.5, unit: "kilogram" });
    });

    it("toHerp falls back to toHerp.fallBackUnit for unmappable units and reports it", async () => {
        const { entries, sink } = makeSink();
        const result = await transform(
            {
                type: "measure",
                direction: "both",
                unitColumn: "UNIT_KEY",
                unitMap: { Stk: "piece" },
                toHerp: { fallBackUnit: "piece" },
            },
            makeCtx({ report: sink }),
            3,
            undefined,
            { UNIT_KEY: "PAL" },
        );
        expect(result).toEqual({ amount: 3, unit: "piece" });
        expect(entries).toEqual([
            expect.objectContaining({ kind: "unmappableUnit", value: "PAL" }),
        ]);
    });

    it("toHerp without a fallback drops the value on unmappable units (mandatory semantics)", async () => {
        const { entries, sink } = makeSink();
        const result = await transform(
            {
                type: "measure",
                direction: "both",
                unitColumn: "UNIT_KEY",
                unitMap: { Stk: "piece" },
            },
            makeCtx({ report: sink }),
            3,
            undefined,
            { UNIT_KEY: "PAL" },
        );
        expect(result).toBeUndefined();
        expect(entries).toHaveLength(1);
    });

    it("toTable extracts the amount and emits the reverse-mapped external unit key", async () => {
        const emitted: Array<{ column: string; value: unknown }> = [];
        const result = await transform(
            {
                type: "measure",
                direction: "both",
                unitColumn: "UNIT_KEY",
                unitMap: { Stk: "piece" },
                toTable: { unitColumn: "UNIT_KEY" },
            },
            makeCtx({
                direction: "toTable",
                emitColumn: (column, value) => emitted.push({ column, value }),
            }),
            { amount: 7, unit: "piece", baseAmount: 7 },
        );
        expect(result).toBe(7);
        expect(emitted).toEqual([{ column: "UNIT_KEY", value: "Stk" }]);
    });

    it("toTable reverse-maps to the FIRST external key when two map to the same herp unit", async () => {
        const emitted: Array<{ column: string; value: unknown }> = [];
        const result = await transform(
            {
                type: "measure",
                direction: "both",
                unitColumn: "UNIT_KEY",
                unitMap: { Stk: "piece", Piece: "piece" },
                toTable: { unitColumn: "UNIT_KEY" },
            },
            makeCtx({
                direction: "toTable",
                emitColumn: (column, value) => emitted.push({ column, value }),
            }),
            { amount: 2, unit: "piece" },
        );
        expect(result).toBe(2);
        expect(emitted).toEqual([{ column: "UNIT_KEY", value: "Stk" }]);
    });

    it("toTable writes toTable.fallBackUnit for unmappable herp units and reports it", async () => {
        const emitted: Array<{ column: string; value: unknown }> = [];
        const { entries, sink } = makeSink();
        const result = await transform(
            {
                type: "measure",
                direction: "both",
                unitColumn: "UNIT_KEY",
                unitMap: { Stk: "piece" },
                toTable: { unitColumn: "UNIT_KEY", fallBackUnit: "Stk" },
            },
            makeCtx({
                direction: "toTable",
                report: sink,
                emitColumn: (column, value) => emitted.push({ column, value }),
            }),
            { amount: 1, unit: "pallet", baseAmount: 1 },
        );
        expect(result).toBe(1);
        expect(emitted).toEqual([{ column: "UNIT_KEY", value: "Stk" }]);
        expect(entries).toEqual([
            expect.objectContaining({ kind: "unmappableUnit", value: "pallet" }),
        ]);
    });
});

describe("rtfToText", () => {
    const run = (value: unknown) =>
        transform({ type: "rtfToText", direction: "toHerp" }, makeCtx(), value);

    it("converts a classic cp1252 RTF blob (real AvERP sample shape)", async () => {
        // Verbatim structure of BSAKTX/BARTIN blobs in the demo DB, including
        // the trailing NUL terminator.
        const rtf =
            "{\\rtf1\\ansi\\ansicpg1252\\deff0\\deflang1031{\\fonttbl{\\f0\\fnil\\fcharset0 Arial;}}\r\n" +
            "\\viewkind4\\uc1\\pard\\fs16 ma\\'dfliche Anpassung \r\n" +
            "\\par qualitative Aufbereitung\r\n" +
            "\\par }\r\n ";
        await expect(run(rtf)).resolves.toBe("maßliche Anpassung\nqualitative Aufbereitung");
    });

    it("decodes unicode escapes with their cp1252 fallback skipped", async () => {
        // Second real shape: \uc1 + \u252 followed by the ANSI fallback \'fc.
        const rtf =
            "{\\rtf1\\fbidis\\ansi\\ansicpg0\\uc1\\deff0\\deflang0\\deflangfe0\\notvatxbx" +
            "{\\fonttbl{\\f0\\fnil Arial;}{\\f1\\fnil\\fcharset0 Arial;}}{\\colortbl;}{\\stylesheet}\r\n\r\n\r\n" +
            "\\pard\\fi0\\li0\\ql\\ri0\\sb0\\sa0\\itap0 \\plain \\f1\\fs16 Satzkosten f\\u252 \\'fcr Neuteil\\par}";
        await expect(run(rtf)).resolves.toBe("Satzkosten für Neuteil");
    });

    it("keeps umlauts, escaped braces and tabs", async () => {
        const rtf =
            "{\\rtf1\\ansi\\ansicpg1252 Kleber\\'fccken \\{schwarz\\}\\tab EDGE\\line zweite Zeile\\par}";
        await expect(run(rtf)).resolves.toBe("Kleberücken {schwarz}\tEDGE\nzweite Zeile");
    });

    it("drops \\*-destinations and known header groups", async () => {
        const rtf =
            "{\\rtf1\\ansi{\\*\\generator Riched20;}{\\colortbl;\\red0\\green0\\blue0;}Sichtbarer Text\\par}";
        await expect(run(rtf)).resolves.toBe("Sichtbarer Text");
    });

    it("passes non-RTF strings through (NUL-stripped, trimmed)", async () => {
        await expect(run("plain text ")).resolves.toBe("plain text");
    });

    it("passes non-strings through untouched", async () => {
        await expect(run(null)).resolves.toBeNull();
        await expect(run(42)).resolves.toBe(42);
    });

    it("collapses runs of blank lines left by formatting-only paragraphs", async () => {
        const rtf = "{\\rtf1\\ansi erste\\par\\par\\par\\par letzte\\par}";
        await expect(run(rtf)).resolves.toBe("erste\n\nletzte");
    });
});
