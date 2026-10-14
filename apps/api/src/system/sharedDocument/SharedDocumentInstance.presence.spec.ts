import type { ISyncDocumentPresent } from "./SharedDocumentInstance.js";
import TestSetup from "../../../test/TestSetup.js";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../../test/ContentGenerator.js";
import Schema from "../../system/schemas/Schema.js";
import SharedDocumentInstance from "./SharedDocumentInstance.js";

const documentSchema = new Schema("Test").load({
    name: ConfigurationGenerator.fields.fieldString(),
});

const HASH = "$2b$10$presence-hash-of-a-participant";

/**
 * Presence goes to every participant of a shared document: each sees who else is there by the
 * directory view of that user — never their roles or their password hash.
 */
describe("SharedDocumentInstance presence", () => {

    const test = new TestSetup();

    beforeAll(async () => { await test.beforeAll(); });
    beforeEach(async () => { await test.beforeEach(); });
    afterEach(async () => { await test.afterEach(); });
    afterAll(async () => { await test.afterAll(); });

    function participant(realName: string) {
        return test.createUser({
            ...ContentGenerator.users.user([ContentGenerator.users.permission("Test", ["read", "update"])]),
            realName,
            password: HASH,
        });
    }

    it("shows each participant without roles or credentials", async () => {
        const sharedDocument = new SharedDocumentInstance("presence", documentSchema);
        sharedDocument.setInitialDocument({ _hid: "Test.6836de879d7c8de072947781", name: "Joe" });

        const alice = participant("Alice");
        const bob = participant("Bob");
        const aliceDoc = await sharedDocument.join(alice);
        const bobDoc = await sharedDocument.join(bob);

        const seenByBob: ISyncDocumentPresent[][] = [];
        bobDoc.onPresentChange((users) => { seenByBob.push(users); });
        aliceDoc.pingPresent();
        bobDoc.pingPresent();

        const presence = sharedDocument.presence;
        expect(presence.map((entry) => entry.user._hid).sort()).toEqual([alice._hid.toString(), bob._hid.toString()].sort());
        const aliceEntry = presence.find((entry) => entry.user._hid === alice._hid.toString());
        expect(aliceEntry?.user.realName).toBe("Alice");
        expect(aliceEntry?.user.email).toBe(alice.email);
        for (const entry of presence) {
            expect(entry.user).not.toHaveProperty("roles");
            expect(entry.user).not.toHaveProperty("password");
        }
        expect(JSON.stringify(seenByBob)).not.toContain(HASH);
        expect(JSON.stringify(presence)).not.toContain(HASH);
    });
});
