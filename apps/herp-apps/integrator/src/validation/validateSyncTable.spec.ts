import { ValidationError, validateSyncTable } from "./validateSyncTable.js";

const validToHerpOnly = {
    name: "articles",
    serviceName: "AvERP",
    table: "V_BSA",
    entity: "masterdata__products",
    syncOrder: 1,
    sync: {
        toHerp: {
            sources: {
                main: {
                    all: "SELECT * FROM V_BSA",
                    count: "SELECT COUNT(*) FROM V_BSA",
                    id: "SELECT * FROM V_BSA WHERE id = %id%",
                },
            },
            keys: { herp: "sku", column: "MASKENKEY" },
            mapping: [{ herp: "sku", column: "MASKENKEY", mandatory: true }],
        },
    },
};

describe("validateSyncTable", () => {
    it("accepts a minimal valid toHerp config", () => {
        expect(validateSyncTable(validToHerpOnly).name).toBe("articles");
    });

    it("rejects entity without bundle__entity format", () => {
        const bad = { ...validToHerpOnly, entity: "masterdata" };
        expect(() => validateSyncTable(bad)).toThrow(ValidationError);
    });

    it("rejects sync block missing toHerp and fromHerp", () => {
        const bad: any = { ...validToHerpOnly, sync: {} };
        expect(() => validateSyncTable(bad)).toThrow(/at least one of toHerp/);
    });

    it("flags a transformer with unknown type", () => {
        const bad: any = JSON.parse(JSON.stringify(validToHerpOnly));
        bad.sync.toHerp.mapping[0].transform = [{ type: "nope", direction: "toHerp" }];
        const issues = (() => {
            try {
                validateSyncTable(bad);
                return [];
            } catch (e: any) {
                return e.issues;
            }
        })();
        expect(issues.some((i: any) => i.path.endsWith(".type"))).toBe(true);
    });

    it("requires toHerp config when a resolve transformer targets toHerp", () => {
        const bad: any = JSON.parse(JSON.stringify(validToHerpOnly));
        bad.sync.toHerp.mapping[0].transform = [{ type: "resolve", direction: "toHerp" }];
        expect(() => validateSyncTable(bad)).toThrow(/toHerp.*required/);
    });

    it("accepts a fully wired resolve transformer", () => {
        const ok: any = JSON.parse(JSON.stringify(validToHerpOnly));
        ok.sync.toHerp.mapping[0].transform = [
            {
                type: "resolve",
                direction: "toHerp",
                toHerp: { entity: "masterdata__taxes", fieldName: "value" },
            },
        ];
        expect(() => validateSyncTable(ok)).not.toThrow();
    });

    it("accepts direction:both when only one side is defined (toHerp)", () => {
        const ok: any = JSON.parse(JSON.stringify(validToHerpOnly));
        ok.sync.toHerp.mapping[0].transform = [
            {
                type: "resolve",
                direction: "both",
                toHerp: { entity: "masterdata__taxes", fieldName: "value" },
            },
        ];
        expect(() => validateSyncTable(ok)).not.toThrow();
    });

    it("rejects direction:both when neither side is defined", () => {
        const bad: any = JSON.parse(JSON.stringify(validToHerpOnly));
        bad.sync.toHerp.mapping[0].transform = [{ type: "resolve", direction: "both" }];
        expect(() => validateSyncTable(bad)).toThrow(/at least one of toHerp/);
    });

    it("validates a malformed toTable block even when direction is both", () => {
        const bad: any = JSON.parse(JSON.stringify(validToHerpOnly));
        bad.sync.toHerp.mapping[0].transform = [
            {
                type: "resolve",
                direction: "both",
                toHerp: { entity: "masterdata__taxes", fieldName: "value" },
                // shape of resolveMultiple — wrong for resolve
                toTable: { table: "V_BMWST", columnName: "ID" },
            },
        ];
        expect(() => validateSyncTable(bad)).toThrow(/toTable\.(lookupQuery|herpField)/);
    });

    it("requires destination fields when fromHerp is set", () => {
        const bad: any = JSON.parse(JSON.stringify(validToHerpOnly));
        bad.sync.fromHerp = {
            destination: { update: "UPDATE x SET %fields% WHERE id=%id%" }, // missing exists, insert
            sources: { main: { entity: "masterdata__products" } },
            keys: { herp: "sku", column: "MASKENKEY" },
            mapping: [],
        };
        expect(() => validateSyncTable(bad)).toThrow(/destination\.(exists|insert)/);
    });

    it("annotates filename when provided", () => {
        try {
            validateSyncTable({ ...validToHerpOnly, name: 123 }, "articles.yml");
            fail("should have thrown");
        } catch (e: any) {
            expect(e.message).toContain("articles.yml:");
        }
    });
});

interface TestToHerpConfig {
    sync: {
        toHerp: {
            sources: { main: Record<string, unknown> };
            mapping?: Array<Record<string, unknown>>;
            keys: Record<string, unknown>;
            aggregate?: Record<string, unknown>;
        };
        fromHerp?: Record<string, unknown>;
    };
}

describe("validateSyncTable measure transformer", () => {
    const withMeasure = (measure: Record<string, unknown>) => {
        const cfg = JSON.parse(JSON.stringify(validToHerpOnly)) as TestToHerpConfig;
        cfg.sync.toHerp.mapping![0].transform = [{ type: "measure", ...measure }];
        return cfg;
    };

    it("accepts a fixed unit", () => {
        expect(() => validateSyncTable(withMeasure({ direction: "both", unit: "piece" }))).not.toThrow();
    });

    it("accepts unitColumn + unitMap", () => {
        expect(() =>
            validateSyncTable(
                withMeasure({
                    direction: "both",
                    unitColumn: "UNIT_KEY",
                    unitMap: { Stk: "piece" },
                    toHerp: { fallBackUnit: "piece" },
                    toTable: { unitColumn: "UNIT_KEY" },
                }),
            ),
        ).not.toThrow();
    });

    it("rejects a measure without unit and unitMap", () => {
        expect(() => validateSyncTable(withMeasure({ direction: "both" }))).toThrow(
            /either unit or unitMap/,
        );
    });

    it("rejects unit combined with unitMap", () => {
        expect(() =>
            validateSyncTable(
                withMeasure({ direction: "both", unit: "piece", unitMap: { Stk: "piece" } }),
            ),
        ).toThrow(/mutually exclusive/);
    });

    it("rejects unitMap without unitColumn when direction includes toHerp", () => {
        expect(() =>
            validateSyncTable(withMeasure({ direction: "both", unitMap: { Stk: "piece" } })),
        ).toThrow(/unitColumn/);
    });
});

describe("validateSyncTable aggregation", () => {
    const aggregated = () => {
        const cfg = JSON.parse(JSON.stringify(validToHerpOnly)) as TestToHerpConfig;
        cfg.sync.toHerp.keys = { herp: "sku", column: "ARTICLE_KEY", herpField: "fixedPrices" };
        cfg.sync.toHerp.sources.main.byGroup = "SELECT * FROM V_BSA WHERE ARTICLE_KEY = %value%";
        delete cfg.sync.toHerp.mapping; // row-level mapping may be omitted
        cfg.sync.toHerp.aggregate = {
            groupBy: "ARTICLE_KEY",
            sort: "MIN_QTY",
            item: [
                { herp: "minQty", column: "MIN_QTY", mandatory: true },
                { herp: "price", column: "PRICE", mandatory: true },
            ],
        };
        return cfg;
    };

    it("accepts a full aggregate config without a row-level mapping", () => {
        expect(() => validateSyncTable(aggregated())).not.toThrow();
    });

    it("rejects a groupBy that differs from keys.column", () => {
        const bad = aggregated();
        bad.sync.toHerp.aggregate.groupBy = "OTHER";
        expect(() => validateSyncTable(bad)).toThrow(/must equal keys\.column/);
    });

    it("requires keys.herpField when aggregate is set", () => {
        const bad = aggregated();
        delete bad.sync.toHerp.keys.herpField;
        expect(() => validateSyncTable(bad)).toThrow(/herpField/);
    });

    it("rejects an empty item mapping", () => {
        const bad = aggregated();
        bad.sync.toHerp.aggregate.item = [];
        expect(() => validateSyncTable(bad)).toThrow(/non-empty array/);
    });

    it("validates the item mapping entries", () => {
        const bad = aggregated();
        bad.sync.toHerp.aggregate.item = [{ column: "MIN_QTY" }]; // herp missing
        expect(() => validateSyncTable(bad)).toThrow(/aggregate\.item\[0\]\.herp/);
    });

    it("requires sources.main.byGroup when aggregate is set", () => {
        const bad = aggregated();
        delete bad.sync.toHerp.sources.main.byGroup;
        expect(() => validateSyncTable(bad)).toThrow(/byGroup.*required when aggregate/);
    });

    it("rejects a non-string aggregate.keyFnc", () => {
        const bad = aggregated();
        bad.sync.toHerp.aggregate.keyFnc = 42;
        expect(() => validateSyncTable(bad)).toThrow(/keyFnc/);
    });

    it("accepts a string aggregate.keyFnc", () => {
        const ok = aggregated();
        ok.sync.toHerp.aggregate.keyFnc = "articleKeyToSku";
        expect(() => validateSyncTable(ok)).not.toThrow();
    });
});

describe("validateSyncTable byKey / legacy shapes / emit collisions", () => {
    it("rejects a non-string sources.main.byKey", () => {
        const bad = JSON.parse(JSON.stringify(validToHerpOnly)) as TestToHerpConfig;
        bad.sync.toHerp.sources.main.byKey = 42;
        expect(() => validateSyncTable(bad)).toThrow(/byKey/);
    });

    it("names the migration for the legacy resolveMultiple toTable shape", () => {
        const bad = JSON.parse(JSON.stringify(validToHerpOnly)) as TestToHerpConfig;
        bad.sync.toHerp.mapping![0].transform = [
            {
                type: "resolveMultiple",
                direction: "toTable",
                // Old never-implemented shape.
                toTable: { table: "V_BMWST", columnName: "ID" },
            },
        ];
        expect(() => validateSyncTable(bad)).toThrow(/legacy shape.*migrate to.*lookupQuery/s);
    });

    it("flags a measure toTable.unitColumn colliding with a mapped column", () => {
        const bad = JSON.parse(JSON.stringify(validToHerpOnly)) as TestToHerpConfig;
        bad.sync.fromHerp = {
            destination: {
                update: "UPDATE V_BSA SET %fields% WHERE id = %id%",
                insert: "INSERT INTO V_BSA (%fields%) VALUES (%fieldValues%)",
                exists: "SELECT * FROM V_BSA WHERE id = %id%",
            },
            sources: { main: { entity: "masterdata__products" } },
            keys: { herp: "sku", column: "MASKENKEY" },
            mapping: [
                { herp: "sku", column: "MASKENKEY", mandatory: true },
                {
                    herp: "quantity",
                    column: "QTY",
                    transform: [
                        {
                            type: "measure",
                            direction: "toTable",
                            unitMap: { Stk: "piece" },
                            toTable: { unitColumn: "UNIT_KEY" },
                        },
                    ],
                },
                { herp: "unitRaw", column: "UNIT_KEY" },
            ],
        };
        expect(() => validateSyncTable(bad)).toThrow(/collides with a mapping entry/);
    });
});
