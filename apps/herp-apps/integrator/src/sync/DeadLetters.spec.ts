import type { Options } from "sequelize";
import { describe, it, expect, beforeEach, afterEach } from "@jest/globals";
import HashTable from "./HashTable.js";
import DeadLetterStore from "./DeadLetters.js";

describe("DeadLetterStore", () => {
    let hashTable: HashTable;
    let store: DeadLetterStore;

    beforeEach(async () => {
        hashTable = new HashTable({ dialect: "sqlite", storage: ":memory:", logging: false } as Options);
        await hashTable.init();
        store = new DeadLetterStore(hashTable.connection);
        await store.init();
    });
    afterEach(async () => {
        await hashTable.close();
    });

    it("round-trips a payload and reports no payloadError", async () => {
        await store.add({
            syncName: "things",
            direction: "toTable",
            key: "7",
            payload: { externalId: 7, name: "Zora" },
            error: "db down",
            attempts: 2,
        });
        const [letter] = await store.list();
        expect(letter.payload).toEqual({ externalId: 7, name: "Zora" });
        expect(letter.payloadError).toBeUndefined();
    });

    it("surfaces an unparseable stored payload via payloadError instead of a silent {}", async () => {
        await store.add({
            syncName: "things",
            direction: "toTable",
            key: "7",
            payload: { externalId: 7 },
            error: "db down",
            attempts: 1,
        });
        // Corrupt the persisted JSON the way a partial write / manual edit
        // would — the parse fallback used to be a silent `{}`, which made a
        // requeue a no-op that still deleted the letter.
        await hashTable.connection.query("UPDATE `deadLetters` SET payload = '{broken'");

        const [letter] = await store.list();
        expect(letter.payload).toEqual({});
        expect(letter.payloadError).toBeTruthy();
    });
});
