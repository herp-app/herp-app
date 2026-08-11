import type { TransformContext } from "./index.js";
import transform from "./index.js";
import addStrings from "./addStrings.js";
import { ValueFunctions } from "./valueFnc.js";
import InMemoryAdapter from "../adapter/InMemoryAdapter.js";
import { InMemoryHerpClient } from "../sync/InMemoryHerpClient.js";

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
            shout: (v: any) => String(v).toUpperCase(),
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
        expect(String(result)).toMatch(/^Content__masterdata__taxes\./);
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

    it("looks up a source-table id by herp _hid (toTable direction)", async () => {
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
