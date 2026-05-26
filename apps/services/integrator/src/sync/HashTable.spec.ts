import HashTable from "./HashTable.js";

function makeHashTable() {
    return new HashTable({ dialect: "sqlite", storage: ":memory:", logging: false } as any);
}

describe("HashTable", () => {
    let ht: HashTable;
    beforeEach(async () => {
        ht = makeHashTable();
        await ht.init();
    });
    afterEach(async () => {
        await ht.close();
    });

    it("creates a sequelize model and persists rows", async () => {
        const model = await ht.createHashtable("foo");
        await ht.recordSourceSync(model, "1", { a: 1 }, { a: 1 });
        const r = await model.findOne({ where: { syncId: "1" } });
        expect(r?.dataValues.table).toBeTruthy();
        expect(r?.dataValues.herp).toBeTruthy();
        expect(r?.dataValues.tableBase).toBe(r?.dataValues.table);
    });

    it("inspect reports no changes on identical data", async () => {
        const model = await ht.createHashtable("foo");
        await ht.recordSourceSync(model, "1", { a: 1 }, { a: 1 });
        const check = await ht.inspect(model, "1", { source: { a: 1 }, herp: { a: 1 } });
        expect(check.sourceChanged).toBe(false);
        expect(check.herpChanged).toBe(false);
        expect(check.conflict).toBe(false);
    });

    it("inspect reports sourceChanged after a row mutation", async () => {
        const model = await ht.createHashtable("foo");
        await ht.recordSourceSync(model, "1", { a: 1 }, { a: 1 });
        const check = await ht.inspect(model, "1", { source: { a: 2 } });
        expect(check.sourceChanged).toBe(true);
    });

    it("detects a conflict when both sides changed", async () => {
        const model = await ht.createHashtable("foo");
        await ht.recordSourceSync(model, "1", { a: 1 }, { a: 1 });
        const check = await ht.inspect(model, "1", {
            source: { a: 9 },
            herp: { a: 7 },
        });
        expect(check.sourceChanged).toBe(true);
        expect(check.herpChanged).toBe(true);
        expect(check.conflict).toBe(true);
    });

    it("does not flag a conflict when only one side changed", async () => {
        const model = await ht.createHashtable("foo");
        await ht.recordSourceSync(model, "1", { a: 1 }, { a: 1 });
        const check = await ht.inspect(model, "1", { source: { a: 9 }, herp: { a: 1 } });
        expect(check.conflict).toBe(false);
    });

    it("ignores updatedAt/updatedBy when hashing herp values", async () => {
        const model = await ht.createHashtable("foo");
        await ht.recordSourceSync(model, "1", { a: 1 }, { a: 1, updatedAt: "t1" });
        const check = await ht.inspect(model, "1", { herp: { a: 1, updatedAt: "t9" } });
        expect(check.herpChanged).toBe(false);
    });

    it("adds missing columns to a legacy hash table on startup", async () => {
        // Sequelize pluralises model name `legacy` → table `legacies`.
        // Create the legacy-shape table on disk first, so createHashtable
        // sees an existing table that is missing herpBase / tableBase.
        await ht.connection.query(
            "CREATE TABLE legacies (id INTEGER PRIMARY KEY AUTOINCREMENT, syncId VARCHAR(255) NOT NULL UNIQUE, herp VARCHAR(255), `table` VARCHAR(255), createdAt DATETIME NOT NULL, updatedAt DATETIME NOT NULL);",
        );
        await ht.connection.query(
            "INSERT INTO legacies (syncId, herp, `table`, createdAt, updatedAt) VALUES ('123', 'abc', 'def', datetime('now'), datetime('now'));",
        );

        // The migration runs as part of createHashtable.
        const model = await ht.createHashtable("legacy");

        // findOne should now succeed against the upgraded schema.
        const row = await model.findOne({ where: { syncId: "123" } });
        expect(row?.dataValues.herp).toBe("abc");
        expect(row?.dataValues.table).toBe("def");
        // Newly-added columns exist and are null.
        expect(row?.dataValues.herpBase).toBeNull();
        expect(row?.dataValues.tableBase).toBeNull();

        // And inspect() (the actual failing call from the bug report) works.
        const check = await ht.inspect(model, "123", { source: { a: 1 } });
        expect(check.sourceChanged).toBe(true);
    });
});
