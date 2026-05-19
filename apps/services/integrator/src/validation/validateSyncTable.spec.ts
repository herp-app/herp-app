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
