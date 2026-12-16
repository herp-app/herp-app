import { ValidationError, validateSyncTable } from "./validateSyncTable.js";

/**
 * @file Unit tests of the sync table validation, including the aggregate options (join, itemField, parentValues, followParent),
 * deleteMissing with its present query, updateOnly and retryLive.
 */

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

    it("accepts enabled: false and rejects a non-boolean enabled", () => {
        expect(validateSyncTable({ ...validToHerpOnly, enabled: false }).enabled).toBe(false);
        expect(() => validateSyncTable({ ...validToHerpOnly, enabled: "no" })).toThrow(/enabled/);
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

    it("accepts a hooks module filename", () => {
        const cfg = { ...validToHerpOnly, hooks: "articleImport.cjs" };
        expect(validateSyncTable(cfg).hooks).toBe("articleImport.cjs");
    });

    it("rejects hooks with path separators or wrong extension", () => {
        expect(() => validateSyncTable({ ...validToHerpOnly, hooks: "../evil.cjs" })).toThrow(/hooks/);
        expect(() => validateSyncTable({ ...validToHerpOnly, hooks: "sub/dir.cjs" })).toThrow(/hooks/);
        expect(() => validateSyncTable({ ...validToHerpOnly, hooks: "notAModule.yml" })).toThrow(/hooks/);
        expect(() => validateSyncTable({ ...validToHerpOnly, hooks: 42 })).toThrow(/hooks/);
    });

    it("rejects hooks on a table without a toHerp block", () => {
        const bad = {
            ...validToHerpOnly,
            hooks: "articleImport.cjs",
            sync: {
                fromHerp: {
                    destination: {
                        update: "UPDATE V_BSA SET %fields% WHERE id = %id%",
                        insert: "INSERT INTO V_BSA (%fields%) VALUES (%fieldValues%)",
                        exists: "SELECT * FROM V_BSA WHERE id = %id%",
                    },
                    sources: { main: { entity: "masterdata__products" } },
                    keys: { herp: "sku", column: "MASKENKEY" },
                    mapping: [{ herp: "sku", column: "MASKENKEY", mandatory: true }],
                },
            },
        };
        expect(() => validateSyncTable(bad)).toThrow(/requires a sync\.toHerp block/);
    });
});

describe("validateSyncTable createOnly (append-only targets)", () => {
    const createOnlyConfig = () => {
        const cfg = JSON.parse(JSON.stringify(validToHerpOnly)) as TestToHerpConfig & Record<string, unknown>;
        cfg.sync.toHerp.keys = { column: "ID" };
        (cfg.sync.toHerp as Record<string, unknown>).createOnly = true;
        return cfg;
    };

    it("accepts a createOnly table without keys.herp", () => {
        expect(() => validateSyncTable(createOnlyConfig())).not.toThrow();
    });

    it("requires keys.herp when createOnly is not set", () => {
        const bad = createOnlyConfig();
        delete (bad.sync.toHerp as Record<string, unknown>).createOnly;
        expect(() => validateSyncTable(bad)).toThrow(/keys\.herp.*required unless createOnly/);
    });

    it("rejects a non-boolean createOnly", () => {
        const bad = createOnlyConfig();
        (bad.sync.toHerp as Record<string, unknown>).createOnly = "yes";
        expect(() => validateSyncTable(bad)).toThrow(/createOnly.*boolean/);
    });

    it("accepts a boolean keepAuditFields and rejects any other value", () => {
        const good = JSON.parse(JSON.stringify(validToHerpOnly)) as TestToHerpConfig & Record<string, unknown>;
        (good.sync.toHerp as Record<string, unknown>).keepAuditFields = true;
        expect(() => validateSyncTable(good)).not.toThrow();

        const bad = JSON.parse(JSON.stringify(validToHerpOnly)) as TestToHerpConfig & Record<string, unknown>;
        (bad.sync.toHerp as Record<string, unknown>).keepAuditFields = "yes";
        expect(() => validateSyncTable(bad)).toThrow(/keepAuditFields.*boolean/);
    });

    it("rejects createOnly combined with aggregate", () => {
        const bad = createOnlyConfig();
        bad.sync.toHerp.keys = { herp: "averpId", column: "ID", herpField: "fixedPrices" };
        bad.sync.toHerp.sources.main.byGroup = "SELECT * FROM V_BSA WHERE ID = %value%";
        bad.sync.toHerp.aggregate = {
            groupBy: "ID",
            item: [{ herp: "qty", column: "QTY", mandatory: true }],
        };
        expect(() => validateSyncTable(bad)).toThrow(/incompatible with aggregate/);
    });
});

describe("validateSyncTable concat aggregation (join/itemField)", () => {
    const joined = () => {
        const cfg = JSON.parse(JSON.stringify(validToHerpOnly)) as TestToHerpConfig;
        cfg.sync.toHerp.keys = { herp: "averpId", column: "BSA_ID", herpField: "manufacturingText" };
        cfg.sync.toHerp.sources.main.byGroup = "SELECT * FROM T WHERE BSA_ID = %value%";
        delete cfg.sync.toHerp.mapping;
        cfg.sync.toHerp.aggregate = {
            groupBy: "BSA_ID",
            sort: "ID",
            join: "\n\n",
            itemField: "text",
            item: [{ herp: "text", column: "TEXT", mandatory: true }],
        };
        return cfg;
    };

    it("accepts join together with itemField", () => {
        expect(() => validateSyncTable(joined())).not.toThrow();
    });

    it("requires itemField when join is set", () => {
        const bad = joined();
        delete bad.sync.toHerp.aggregate!.itemField;
        expect(() => validateSyncTable(bad)).toThrow(/itemField.*required when join/);
    });

    it("rejects itemField without join", () => {
        const bad = joined();
        delete bad.sync.toHerp.aggregate!.join;
        expect(() => validateSyncTable(bad)).toThrow(/only meaningful together with join/);
    });

    it("rejects a non-string join", () => {
        const bad = joined();
        bad.sync.toHerp.aggregate!.join = 7;
        expect(() => validateSyncTable(bad)).toThrow(/join.*must be string/);
    });

    it("accepts an rtfToText transformer in the item mapping", () => {
        const ok = joined();
        ok.sync.toHerp.aggregate!.item = [
            {
                herp: "text",
                column: "TEXT",
                mandatory: true,
                transform: [{ type: "rtfToText", direction: "toHerp" }],
            },
        ];
        expect(() => validateSyncTable(ok)).not.toThrow();
    });

    it("accepts parentValues as an object of field paths", () => {
        const ok = joined();
        ok.sync.toHerp.aggregate!.parentValues = { "priceTable.origin": "imported" };
        expect(() => validateSyncTable(ok)).not.toThrow();
    });

    it("rejects parentValues that is not an object", () => {
        const bad = joined();
        bad.sync.toHerp.aggregate!.parentValues = "imported";
        expect(() => validateSyncTable(bad)).toThrow(/parentValues.*must be object/);
    });

    it("accepts followParent as the name of the table whose change events it follows", () => {
        const ok = joined();
        ok.sync.toHerp.aggregate!.followParent = "articles";
        expect(() => validateSyncTable(ok)).not.toThrow();
    });

    it("rejects followParent that is not a name", () => {
        for (const value of ["", 3, { name: "articles" }]) {
            const bad = joined();
            bad.sync.toHerp.aggregate!.followParent = value;
            expect(() => validateSyncTable(bad)).toThrow(/followParent.*must be the name of a table/);
        }
    });
});

describe("validateSyncTable skip.filter (manual-curation guard)", () => {
    const withSkip = (skip: unknown) => {
        const cfg = JSON.parse(JSON.stringify(validToHerpOnly)) as typeof validToHerpOnly & { sync: { toHerp: Record<string, unknown> } };
        cfg.sync.toHerp.skip = skip;
        return cfg;
    };

    it("accepts a skip block with a herp filter", () => {
        expect(() => validateSyncTable(withSkip({ filter: { fields: { syncProtected: { $eq: true } } } }))).not.toThrow();
    });

    it("rejects a skip block without a filter object", () => {
        expect(() => validateSyncTable(withSkip({}))).toThrow(/sync\.toHerp\.skip.*filter/);
        expect(() => validateSyncTable(withSkip({ filter: "syncProtected" }))).toThrow(/sync\.toHerp\.skip.*filter/);
    });

    it("rejects skip combined with createOnly (no herp-side key to match by)", () => {
        const cfg = withSkip({ filter: { fields: { syncProtected: { $eq: true } } } });
        // the validator, not the type, decides that herp may be missing for createOnly
        cfg.sync.toHerp.keys = { column: "MASKENKEY" } as typeof cfg.sync.toHerp.keys;
        cfg.sync.toHerp.createOnly = true;
        expect(() => validateSyncTable(cfg)).toThrow(/skip.*incompatible with createOnly/);
    });
});

describe("validateSyncTable deleteMissing", () => {
    type Config = typeof validToHerpOnly & { sync: { toHerp: Record<string, unknown> } } & Record<string, unknown>;
    const withToHerp = (patch: Record<string, unknown>): Config => {
        const cfg = JSON.parse(JSON.stringify(validToHerpOnly)) as Config;
        Object.assign(cfg.sync.toHerp, patch);
        return cfg;
    };
    const fromHerpOnly = (fromHerp: Record<string, unknown> = {}) => ({
        ...validToHerpOnly,
        sync: {
            fromHerp: {
                destination: {
                    update: "UPDATE V_BSA SET %fields% WHERE id = %id%",
                    insert: "INSERT INTO V_BSA (%fields%) VALUES (%fieldValues%)",
                    exists: "SELECT * FROM V_BSA WHERE id = %id%",
                },
                sources: { main: { entity: "masterdata__products" } },
                keys: { herp: "sku", column: "MASKENKEY" },
                mapping: [{ herp: "sku", column: "MASKENKEY", mandatory: true }],
                ...fromHerp,
            },
        },
    });

    it("accepts deleteMissing on a row table under sync.toHerp", () => {
        expect(validateSyncTable(withToHerp({ deleteMissing: true })).sync.toHerp?.deleteMissing).toBe(true);
        expect(() => validateSyncTable(withToHerp({ deleteMissing: false }))).not.toThrow();
    });

    it("rejects a non-boolean deleteMissing", () => {
        expect(() => validateSyncTable(withToHerp({ deleteMissing: "yes" }))).toThrow(/sync\.toHerp\.deleteMissing.*boolean/);
    });

    it("rejects deleteMissing on an aggregate table", () => {
        const cfg = withToHerp({
            deleteMissing: true,
            sources: {
                main: { ...validToHerpOnly.sync.toHerp.sources.main, byGroup: "SELECT * FROM V_BSA WHERE MASKENKEY = %value%" },
            },
            keys: { herp: "sku", column: "MASKENKEY", herpField: "tiers" },
            aggregate: { groupBy: "MASKENKEY", item: [{ herp: "qty", column: "QTY" }] },
        });
        delete cfg.sync.toHerp.mapping;
        expect(() => validateSyncTable(cfg)).toThrow(/deleteMissing.*incompatible with aggregate/);
    });

    it("rejects deleteMissing on a createOnly table", () => {
        const cfg = withToHerp({ deleteMissing: true, createOnly: true, keys: { column: "MASKENKEY" } });
        expect(() => validateSyncTable(cfg)).toThrow(/deleteMissing.*incompatible with createOnly/);
    });

    it("rejects deleteMissing when no mapping entry writes keys.herp", () => {
        const cfg = withToHerp({ deleteMissing: true, mapping: [{ herp: "title", column: "ARTBEZ" }] });
        expect(() => validateSyncTable(cfg)).toThrow(/deleteMissing.*mapping entry for keys\.herp/);
    });

    it("rejects deleteMissing on a table without toHerp, wherever it is placed", () => {
        expect(() => validateSyncTable(fromHerpOnly({ deleteMissing: true }))).toThrow(/sync\.fromHerp\.deleteMissing.*sync\.toHerp/);
        expect(() => validateSyncTable({ ...fromHerpOnly(), deleteMissing: true })).toThrow(/:?deleteMissing.*sync\.toHerp/);
        expect(() => validateSyncTable({ ...validToHerpOnly, deleteMissing: true })).toThrow(/deleteMissing.*belongs under sync\.toHerp/);
    });
});

describe("validateSyncTable present, updateOnly and retryLive", () => {
    type Config = typeof validToHerpOnly & { sync: { toHerp: Record<string, unknown> } } & Record<string, unknown>;
    const withToHerp = (patch: Record<string, unknown>): Config => {
        const cfg = JSON.parse(JSON.stringify(validToHerpOnly)) as Config;
        Object.assign(cfg.sync.toHerp, patch);
        return cfg;
    };
    const withPresent = (present: unknown, patch: Record<string, unknown> = { deleteMissing: true }): Config =>
        withToHerp({ ...patch, sources: { main: { ...validToHerpOnly.sync.toHerp.sources.main, present } } });

    it("accepts a present query next to deleteMissing", () => {
        expect(validateSyncTable(withPresent("SELECT MASKENKEY FROM BSA")).sync.toHerp?.sources.main.present).toBe("SELECT MASKENKEY FROM BSA");
    });

    it("rejects a present query that is no string or has no deleteMissing to serve", () => {
        expect(() => validateSyncTable(withPresent(42))).toThrow(/sources\.main\.present.*string/);
        expect(() => validateSyncTable(withPresent("SELECT MASKENKEY FROM BSA", {}))).toThrow(/sources\.main\.present.*deleteMissing/);
    });

    it("accepts updateOnly and rejects a non-boolean one", () => {
        expect(validateSyncTable(withToHerp({ updateOnly: true })).sync.toHerp?.updateOnly).toBe(true);
        expect(() => validateSyncTable(withToHerp({ updateOnly: "yes" }))).toThrow(/sync\.toHerp\.updateOnly.*boolean/);
    });

    it("rejects updateOnly with createOnly, deleteMissing or an aggregate", () => {
        expect(() => validateSyncTable(withToHerp({ updateOnly: true, createOnly: true, keys: { column: "MASKENKEY" } }))).toThrow(
            /updateOnly.*incompatible with createOnly/,
        );
        expect(() => validateSyncTable(withToHerp({ updateOnly: true, deleteMissing: true }))).toThrow(/updateOnly.*incompatible with deleteMissing/);
        const aggregate = withToHerp({
            updateOnly: true,
            sources: {
                main: { ...validToHerpOnly.sync.toHerp.sources.main, byGroup: "SELECT * FROM V_BSA WHERE MASKENKEY = %value%" },
            },
            keys: { herp: "sku", column: "MASKENKEY", herpField: "tiers" },
            aggregate: { groupBy: "MASKENKEY", item: [{ herp: "qty", column: "QTY" }] },
        });
        delete aggregate.sync.toHerp.mapping;
        expect(() => validateSyncTable(aggregate)).toThrow(/updateOnly.*incompatible with aggregate/);
    });

    it("accepts retryLive as a list of delays in seconds and rejects anything else", () => {
        expect(validateSyncTable(withToHerp({ retryLive: [30, 120] })).sync.toHerp?.retryLive).toEqual([30, 120]);
        expect(() => validateSyncTable(withToHerp({ retryLive: 30 }))).toThrow(/sync\.toHerp\.retryLive/);
        expect(() => validateSyncTable(withToHerp({ retryLive: [30, 0] }))).toThrow(/sync\.toHerp\.retryLive/);
        expect(() => validateSyncTable(withToHerp({ retryLive: ["30"] }))).toThrow(/sync\.toHerp\.retryLive/);
    });
});
