import InMemoryAdapter from "./InMemoryAdapter.js";

describe("InMemoryAdapter", () => {
    it("count / pageAll / getById operate on the seeded rows", async () => {
        const a = new InMemoryAdapter();
        a.seed("THINGS", [
            { ID: 1, NAME: "a" },
            { ID: 2, NAME: "b" },
        ]);
        expect(await a.count("SELECT COUNT(*) FROM THINGS")).toBe(2);
        expect(await a.pageAll("SELECT * FROM THINGS", 0, 10)).toHaveLength(2);
        expect((await a.getById("SELECT * FROM THINGS WHERE id = %id%", 2))?.NAME).toBe("b");
    });

    it("update writes back into the seeded rows", async () => {
        const a = new InMemoryAdapter();
        a.seed("THINGS", [{ ID: 1, NAME: "old" }]);
        await a.update("UPDATE THINGS SET %fields% WHERE id = %id%", ["NAME=?"], ["new"], 1);
        expect(a.rows("THINGS")[0].NAME).toBe("new");
    });

    it("onChange listeners receive emit events", async () => {
        const a = new InMemoryAdapter();
        const events: any[] = [];
        const stop = a.onChange("THINGS", (ev) => events.push(ev));
        a.emit("THINGS", "1");
        stop();
        a.emit("THINGS", "2");
        expect(events).toEqual([{ table: "THINGS", id: "1" }]);
    });
});
