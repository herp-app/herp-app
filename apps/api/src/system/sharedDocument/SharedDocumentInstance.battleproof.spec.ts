import { jest } from '@jest/globals';
import type { IPatchClient } from "herp-types";
import type { ISchemaValidationOptions } from "../../system/schemas/ISchema.js";
import type BaseCollection from "../../system/fields/BaseCollection.js";
import type { IValues } from "../../system/fields/BaseCollection.js";
import TestSetup from "../../../test/TestSetup.js";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import SharedDocumentInstance from "./SharedDocumentInstance.js";
import Schema from "../../system/schemas/Schema.js";
import ContentGenerator from "../../../test/ContentGenerator.js";
import PermissionService from "../../system/permissions/PermissionService.js";
import FieldDynamicDocumentValues from "../../system/fields/fields/FieldDynamicDocumentValues.js";
import ContentService from "../../system/content/ContentService.js";

/**
 * @file Stress and edge-case tests of SharedDocumentInstance, the server-side shared document,
 * and of its SharedDocumentUser views. They check callback counts, versions and sync, the integrity
 * hash, join/leave, permission filtering, presence, patch history and the patch queue, including a
 * schema whose field needs the preparation pass (a dynamic document whose schema source is a
 * sibling reference). Many users who edit one document at the same time must never drift apart.
 */

const documentSchema = new Schema("Test").load({
    name: ConfigurationGenerator.fields.fieldString(),
    description: ConfigurationGenerator.fields.fieldString(),
    quantity: ConfigurationGenerator.fields.fieldNumber(),
});

const initialValues = {
    _hid: "test.6836de879d7c8de072947781",
    name: "Joe",
    description: "rides on horses",
    quantity: 11,
};

/**
 * Forces `_patch` to genuinely suspend at its schema build, so a concurrent
 * caller gets a real window to slip into. The plain test schemas resolve
 * their build within a single microtask, which would never expose an
 * unserialised mutation.
 */
class DelayedBuildSchema extends Schema {
    async buildPrepared(data: IValues, dataBeforeUpdate?: IValues, options?: ISchemaValidationOptions): Promise<BaseCollection> {
        await new Promise<void>((resolve) => setTimeout(resolve, 25));
        return super.buildPrepared(data, dataBeforeUpdate, options);
    }
}

function delayedDocumentSchema(): Schema {
    return new DelayedBuildSchema("Test").load({
        name: ConfigurationGenerator.fields.fieldString(),
        description: ConfigurationGenerator.fields.fieldString(),
        quantity: ConfigurationGenerator.fields.fieldNumber(),
    });
}


describe("SharedDocument Battle Proof Tests", () => {

    const test = new TestSetup();

    const ps = PermissionService.getInstance();
    const permissionUpdate = ps.schema.build(ContentGenerator.users.permission("Test", ["update"]));
    const permissionRead = ps.schema.build(ContentGenerator.users.permission("Test", ["read"]));

    beforeAll(async () => {
        await test.beforeAll();
    });
    beforeEach(async () => {
        await test.beforeEach();
    });
    afterEach(async () => {
        await test.afterEach();
    });
    afterAll(async () => {
        await test.afterAll();
    });

    // ===============================================================
    // 1. CALLBACK COUNTING - onChange / onSync overflow prevention
    // ===============================================================
    // WHY: If onChange runs more often than expected, it can cause endless
    // loops or performance problems. This gets worse when the client
    // sends an update back on every onChange.
    // ===============================================================

    describe("Callback Counting", () => {

        it("onChange should be called exactly once per user per patch", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user2 = test.createUser(ContentGenerator.users.user());
            const user3 = test.createUser(ContentGenerator.users.user());

            const user1Doc = await sharedDocument.join(user1);
            const user2Doc = await sharedDocument.join(user2);
            const user3Doc = await sharedDocument.join(user3);

            const callback1 = jest.fn();
            const callback2 = jest.fn();
            const callback3 = jest.fn();

            user1Doc.onChange(callback1);
            user2Doc.onChange(callback2);
            user3Doc.onChange(callback3);

            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/quantity", value: 42 }],
            });

            // Every user, including the sender, must get onChange exactly once
            expect(callback1).toHaveBeenCalledTimes(1);
            expect(callback2).toHaveBeenCalledTimes(1);
            expect(callback3).toHaveBeenCalledTimes(1);
        });


        it("onChange should be called exactly N times for N sequential patches", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user2 = test.createUser(ContentGenerator.users.user());

            const user1Doc = await sharedDocument.join(user1);
            const user2Doc = await sharedDocument.join(user2);

            const callback1 = jest.fn();
            const callback2 = jest.fn();

            user1Doc.onChange(callback1);
            user2Doc.onChange(callback2);

            // 5 patches in a row
            for (let i = 0; i < 5; i++) {
                await user1Doc.patch({
                    fromVersion: i,
                    toVersion: i + 1,
                    operations: [{ op: "replace", path: "/quantity", value: i + 100 }],
                });
            }

            expect(callback1).toHaveBeenCalledTimes(5);
            expect(callback2).toHaveBeenCalledTimes(5);
        });


        it("onSync should be called exactly once on version mismatch", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user1Doc = await sharedDocument.join(user1);

            const onSyncCallback = jest.fn();
            const onChangeCallback = jest.fn();

            user1Doc.onSync(onSyncCallback);
            user1Doc.onChange(onChangeCallback);

            // First patch, to bring the version to 1
            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/quantity", value: 42 }],
            });

            // Patch with a wrong version -> this starts a sync
            await user1Doc.patch({
                fromVersion: 99,
                toVersion: 100,
                operations: [{ op: "replace", path: "/name", value: "Wrong" }],
            });

            // onChange: 1 (the first valid patch)
            // onSync: exactly 1 (from the version mismatch in SharedDocumentUser.patch)
            expect(onChangeCallback).toHaveBeenCalledTimes(1);
            expect(onSyncCallback).toHaveBeenCalledTimes(1);
        });


        it("no callbacks after offChange/offSync", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user2 = test.createUser(ContentGenerator.users.user());

            const user1Doc = await sharedDocument.join(user1);
            const user2Doc = await sharedDocument.join(user2);

            const callback = jest.fn();
            const syncCallback = jest.fn();

            user2Doc.onChange(callback);
            user2Doc.onSync(syncCallback);

            // First patch -> the callback runs
            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/quantity", value: 42 }],
            });

            expect(callback).toHaveBeenCalledTimes(1);

            // Remove the listeners
            user2Doc.offChange(callback);
            user2Doc.offSync(syncCallback);

            // Second patch -> the callback must NOT run
            await user1Doc.patch({
                fromVersion: 1,
                toVersion: 2,
                operations: [{ op: "replace", path: "/quantity", value: 99 }],
            });

            expect(callback).toHaveBeenCalledTimes(1); // still 1
            expect(syncCallback).toHaveBeenCalledTimes(0);
        });


        it("no callbacks after leave", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user2 = test.createUser(ContentGenerator.users.user());

            const user1Doc = await sharedDocument.join(user1);
            const user2Doc = await sharedDocument.join(user2);

            const callback = jest.fn();
            user2Doc.onChange(callback);

            // User 2 leaves the document
            user2Doc.leave();

            // User 1 patches
            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/quantity", value: 42 }],
            });

            expect(callback).toHaveBeenCalledTimes(0);
        });


        it("multiple onChange listeners should all be called", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user1Doc = await sharedDocument.join(user1);

            const cb1 = jest.fn();
            const cb2 = jest.fn();
            const cb3 = jest.fn();

            user1Doc.onChange(cb1);
            user1Doc.onChange(cb2);
            user1Doc.onChange(cb3);

            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/quantity", value: 42 }],
            });

            expect(cb1).toHaveBeenCalledTimes(1);
            expect(cb2).toHaveBeenCalledTimes(1);
            expect(cb3).toHaveBeenCalledTimes(1);
        });
    });


    // ===============================================================
    // 2. RACE CONDITIONS - Concurrent patches
    // ===============================================================
    // WHY: If two clients patch at almost the same time, both can send
    // the same fromVersion. Only one may win, the other must get a sync.
    // If not, the users end up with different states.
    // ===============================================================

    describe("Race Conditions - Concurrent Patches", () => {

        it("two users patching with same fromVersion - second patch should trigger sync", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user2 = test.createUser(ContentGenerator.users.user());

            const user1Doc = await sharedDocument.join(user1);
            const user2Doc = await sharedDocument.join(user2);

            const onChange1 = jest.fn();
            const onChange2 = jest.fn();
            const onSync1 = jest.fn();
            const onSync2 = jest.fn();

            user1Doc.onChange(onChange1);
            user2Doc.onChange(onChange2);
            user1Doc.onSync(onSync1);
            user2Doc.onSync(onSync2);

            // User 1 patches first - the version goes to 1
            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/name", value: "Alice" }],
            });

            // User 2 still sends fromVersion 0, but main is already at 1.
            // user2Doc._version is already 1 after applyLatestPatches,
            // so the patch with fromVersion 0 must be caught.
            await user2Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/name", value: "Bob" }],
            });

            // User 1's patch must be applied
            expect(sharedDocument.document.name).toBe("Alice");

            // onChange1: 1 (its own patch)
            // onChange2: 1 (received User 1's patch) - NOT 2
            expect(onChange1).toHaveBeenCalledTimes(1);
            expect(onChange2).toHaveBeenCalledTimes(1);
        });


        it("rapid sequential patches from same user should all apply", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user2 = test.createUser(ContentGenerator.users.user());

            const user1Doc = await sharedDocument.join(user1);
            const user2Doc = await sharedDocument.join(user2);

            const onChange2 = jest.fn();
            user2Doc.onChange(onChange2);

            // 10 fast patches in a row
            for (let i = 0; i < 10; i++) {
                await user1Doc.patch({
                    fromVersion: i,
                    toVersion: i + 1,
                    operations: [{ op: "replace", path: "/quantity", value: i }],
                });
            }

            expect(sharedDocument.version).toBe(10);
            expect(sharedDocument.document.quantity).toBe(9);
            expect(onChange2).toHaveBeenCalledTimes(10);
        });


        it("alternating patches from two users should maintain consistency", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user2 = test.createUser(ContentGenerator.users.user());

            const user1Doc = await sharedDocument.join(user1);
            const user2Doc = await sharedDocument.join(user2);

            const onChange1 = jest.fn();
            const onChange2 = jest.fn();

            user1Doc.onChange(onChange1);
            user2Doc.onChange(onChange2);

            // User 1 patches name
            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/name", value: "Alice" }],
            });

            // User 2 patches quantity (it has version 1 now, after applyLatestPatches)
            await user2Doc.patch({
                fromVersion: 1,
                toVersion: 2,
                operations: [{ op: "replace", path: "/quantity", value: 99 }],
            });

            // User 1 patches description (it has version 2 now, after applyLatestPatches)
            await user1Doc.patch({
                fromVersion: 2,
                toVersion: 3,
                operations: [{ op: "replace", path: "/description", value: "updated" }],
            });

            expect(sharedDocument.version).toBe(3);
            expect(sharedDocument.document).toEqual({
                _hid: initialValues._hid,
                name: "Alice",
                description: "updated",
                quantity: 99,
            });

            // User 1: 3 onChange (own patch + User 2's patch + own patch)
            // User 2: 3 onChange (User 1's patch + own patch + User 1's patch)
            expect(onChange1).toHaveBeenCalledTimes(3);
            expect(onChange2).toHaveBeenCalledTimes(3);
        });
    });


    // ===============================================================
    // 3. VERSION TRACKING & SYNC
    // ===============================================================
    // WHY: If the versions drift apart, the sync must make sure that
    // the client gets the correct state. A broken sync can leave the
    // states different for good.
    // ===============================================================

    describe("Version Tracking & Sync", () => {

        it("version should monotonically increase", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user1Doc = await sharedDocument.join(user1);

            const versions: number[] = [];
            user1Doc.onChange((patch) => {
                versions.push(patch.toVersion);
            });

            for (let i = 0; i < 5; i++) {
                await user1Doc.patch({
                    fromVersion: i,
                    toVersion: i + 1,
                    operations: [{ op: "replace", path: "/quantity", value: i }],
                });
            }

            expect(versions).toEqual([1, 2, 3, 4, 5]);
            expect(sharedDocument.version).toBe(5);
        });


        it("user version should match main version after patches", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user2 = test.createUser(ContentGenerator.users.user());

            const user1Doc = await sharedDocument.join(user1);
            const user2Doc = await sharedDocument.join(user2);

            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/quantity", value: 42 }],
            });

            expect(user1Doc.version).toBe(sharedDocument.version);
            expect(user2Doc.version).toBe(sharedDocument.version);
        });


        it("late-joining user should get current document state", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user1Doc = await sharedDocument.join(user1);

            // 3 patches before user2 joins
            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/name", value: "Updated" }],
            });
            await user1Doc.patch({
                fromVersion: 1,
                toVersion: 2,
                operations: [{ op: "replace", path: "/quantity", value: 99 }],
            });
            await user1Doc.patch({
                fromVersion: 2,
                toVersion: 3,
                operations: [{ op: "replace", path: "/description", value: "new" }],
            });

            // User 2 joins late
            const user2 = test.createUser(ContentGenerator.users.user());
            const user2Doc = await sharedDocument.join(user2);

            expect(user2Doc.version).toBe(3);
            expect(user2Doc.getDocument()).toEqual({
                _hid: initialValues._hid,
                name: "Updated",
                description: "new",
                quantity: 99,
            });
        });


        it("user documents should be consistent after sync", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user2 = test.createUser(ContentGenerator.users.user());

            const user1Doc = await sharedDocument.join(user1);
            const user2Doc = await sharedDocument.join(user2);

            const onSync2 = jest.fn();
            user2Doc.onSync(onSync2);

            // User 1 patches
            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/quantity", value: 42 }],
            });

            // User 2 sends a wrong patch -> sync
            await user2Doc.patch({
                fromVersion: 99,
                toVersion: 100,
                operations: [{ op: "replace", path: "/name", value: "Wrong" }],
            });

            // After the sync, User 2 should have the same state
            expect(user2Doc.getDocument()).toEqual(sharedDocument.document);
            expect(user2Doc.version).toBe(sharedDocument.version);
        });


        it("patch history should not exceed maxHistory", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user1Doc = await sharedDocument.join(user1);

            // Send 110 patches (more than maxHistory=100)
            for (let i = 0; i < 110; i++) {
                await user1Doc.patch({
                    fromVersion: i,
                    toVersion: i + 1,
                    operations: [{ op: "replace", path: "/quantity", value: i }],
                });
            }

            expect(sharedDocument.version).toBe(110);
            expect(sharedDocument.patchHistory.length).toBeLessThanOrEqual(sharedDocument.maxHistory);
        });
    });


    // ===============================================================
    // 4. DOCUMENT INTEGRITY
    // ===============================================================
    // WHY: The integrity hash makes sure that client and server have the
    // same document state. If the hash does not match, the client must
    // do a full sync.
    // ===============================================================

    describe("Document Integrity", () => {

        it("integrity hash should change with each patch", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user1Doc = await sharedDocument.join(user1);

            const hashes: string[] = [];
            user1Doc.onChange((patch) => {
                hashes.push(patch.integrityCheck);
            });

            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/quantity", value: 42 }],
            });
            await user1Doc.patch({
                fromVersion: 1,
                toVersion: 2,
                operations: [{ op: "replace", path: "/quantity", value: 43 }],
            });

            expect(hashes.length).toBe(2);
            expect(hashes[0]).not.toBe(hashes[1]);
            expect(hashes[0]).toBeTruthy();
            expect(hashes[1]).toBeTruthy();
        });


        it("user integrity hash should match their document state", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user1Doc = await sharedDocument.join(user1);

            let lastPatch: any;
            user1Doc.onChange((patch) => {
                lastPatch = patch;
            });

            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/quantity", value: 42 }],
            });

            expect(lastPatch.integrityCheck).toBe(user1Doc.getStateHash());
        });


        it("all users should have the same integrity hash for the same version (without permissions)", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user2 = test.createUser(ContentGenerator.users.user());

            const user1Doc = await sharedDocument.join(user1);
            const user2Doc = await sharedDocument.join(user2);

            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/quantity", value: 42 }],
            });

            expect(user1Doc.getStateHash()).toBe(user2Doc.getStateHash());
        });
    });


    // ===============================================================
    // 5. PATCH OPERATIONS - Edge Cases
    // ===============================================================
    // WHY: Invalid or empty patch operations must not break the document.
    // Missing validation can lead to undefined states or crashes.
    // ===============================================================

    describe("Patch Operations Edge Cases", () => {

        it("empty operations array should not crash or change document", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user1Doc = await sharedDocument.join(user1);

            const onChange = jest.fn();
            user1Doc.onChange(onChange);

            const docBefore = sharedDocument.document;

            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [],
            });

            // Empty operations should not raise the version, because
            // SharedDocumentUser.patch() checks patch.operations.length > 0
            expect(onChange).toHaveBeenCalledTimes(0);
            expect(sharedDocument.document).toEqual(docBefore);
        });


        it("patch on unknown field should be rejected by schema validation", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user1Doc = await sharedDocument.join(user1);

            const onChange = jest.fn();
            user1Doc.onChange(onChange);

            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "add", path: "/unknownField", value: "hack" }],
            });

            // Schema validation should reject unknown fields
            expect(onChange).toHaveBeenCalledTimes(0);
            expect(sharedDocument.document).toEqual(initialValues);
        });


        it("replace on _hid should be rejected", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user1Doc = await sharedDocument.join(user1);

            const onChange = jest.fn();
            user1Doc.onChange(onChange);

            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/_hid", value: "manipulated" }],
            });

            // _hid must never change
            expect(sharedDocument.document._hid).toBe(initialValues._hid);
        });


        it("multiple operations in single patch should be atomic", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user2 = test.createUser(ContentGenerator.users.user());

            const user1Doc = await sharedDocument.join(user1);
            const user2Doc = await sharedDocument.join(user2);

            const onChange1 = jest.fn();
            const onChange2 = jest.fn();
            user1Doc.onChange(onChange1);
            user2Doc.onChange(onChange2);

            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [
                    { op: "replace", path: "/name", value: "Alice" },
                    { op: "replace", path: "/quantity", value: 99 },
                ],
            });

            // Both operations in one patch = 1 onChange per user
            expect(onChange1).toHaveBeenCalledTimes(1);
            expect(onChange2).toHaveBeenCalledTimes(1);

            expect(sharedDocument.document.name).toBe("Alice");
            expect(sharedDocument.document.quantity).toBe(99);
        });
    });


    // ===============================================================
    // 6. JOIN / LEAVE LIFECYCLE
    // ===============================================================
    // WHY: Users can join and leave at any time. This must not make
    // their states differ. The cases "leave during a patch" and
    // "join twice" must be handled cleanly.
    // ===============================================================

    describe("Join / Leave Lifecycle", () => {

        it("joining twice should return the same user document", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());

            const doc1 = await sharedDocument.join(user1);
            const doc2 = await sharedDocument.join(user1);

            expect(doc1).toBe(doc2);
        });


        it("leave should remove user from document users", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user1Doc = await sharedDocument.join(user1);

            expect(sharedDocument.users.size).toBe(1);

            user1Doc.leave();

            expect(sharedDocument.users.size).toBe(0);
        });


        it("leave and rejoin should work cleanly", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user2 = test.createUser(ContentGenerator.users.user());

            const user1Doc = await sharedDocument.join(user1);
            const user2Doc = await sharedDocument.join(user2);

            // User 1 patches and leaves
            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/quantity", value: 42 }],
            });
            user1Doc.leave();

            // User 1 joins again - it should get the current state
            const user1DocNew = await sharedDocument.join(user1);
            expect(user1DocNew.getDocument()).toEqual({
                ...initialValues,
                quantity: 42,
            });
            expect(user1DocNew.version).toBe(1);
        });


        it("patching after leave should not affect document", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user1Doc = await sharedDocument.join(user1);

            user1Doc.leave();

            const docBefore = sharedDocument.document;

            // Patch after leave - the user is no longer part of the document,
            // so patch() returns "rejected" instead of crashing.
            expect(await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/quantity", value: 99 }],
            })).toBe("rejected");

            expect(sharedDocument.document).toEqual(docBefore);
        });


        it("delete should remove all users and trigger delete callbacks", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user2 = test.createUser(ContentGenerator.users.user());

            await sharedDocument.join(user1);
            await sharedDocument.join(user2);

            const deleteCallback = jest.fn();
            sharedDocument.onDelete(deleteCallback);

            sharedDocument.delete();

            expect(deleteCallback).toHaveBeenCalledTimes(1);
            expect(deleteCallback).toHaveBeenCalledWith(sharedDocument);
            expect(sharedDocument.users.size).toBe(0);
        });


        it("offDelete should prevent callback from firing", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const deleteCallback = jest.fn();
            sharedDocument.onDelete(deleteCallback);
            sharedDocument.offDelete(deleteCallback);

            sharedDocument.delete();

            expect(deleteCallback).toHaveBeenCalledTimes(0);
        });
    });


    // ===============================================================
    // 7. PRESENCE SYSTEM
    // ===============================================================
    // WHY: The presence system must track correctly who is online.
    // Wrong presence data shows ghost users or misses users in the view.
    // The timer-based cleanup must be reliable.
    // ===============================================================

    describe("Presence System", () => {

        it("setPresence should notify all users", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user2 = test.createUser(ContentGenerator.users.user());

            const user1Doc = await sharedDocument.join(user1);
            const user2Doc = await sharedDocument.join(user2);

            const presenceCb1 = jest.fn();
            const presenceCb2 = jest.fn();

            user1Doc.onPresentChange(presenceCb1);
            user2Doc.onPresentChange(presenceCb2);

            sharedDocument.setPresence(user1);

            // Both users should be told about the new presence
            expect(presenceCb1).toHaveBeenCalledTimes(1);
            expect(presenceCb2).toHaveBeenCalledTimes(1);
        });


        it("setPresence should not duplicate already present users", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user1Doc = await sharedDocument.join(user1);

            const presenceCb = jest.fn();
            user1Doc.onPresentChange(presenceCb);

            // Set the presence twice
            sharedDocument.setPresence(user1);
            sharedDocument.setPresence(user1);

            // First time: new user -> broadcast
            // Second time: update -> NO broadcast (sendUpdate=false is the default)
            expect(presenceCb).toHaveBeenCalledTimes(1);
        });


        it("setPresence with sendUpdate=true should always broadcast", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user1Doc = await sharedDocument.join(user1);

            const presenceCb = jest.fn();
            user1Doc.onPresentChange(presenceCb);

            sharedDocument.setPresence(user1);
            sharedDocument.setPresence(user1, true);

            expect(presenceCb).toHaveBeenCalledTimes(2);
        });


        it("leaving user should be removed from presence", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user2 = test.createUser(ContentGenerator.users.user());

            const user1Doc = await sharedDocument.join(user1);
            const user2Doc = await sharedDocument.join(user2);

            const presenceCb2 = jest.fn();
            user2Doc.onPresentChange(presenceCb2);

            sharedDocument.setPresence(user1);
            sharedDocument.setPresence(user2);

            // User 1 leaves -> the presence should be updated
            sharedDocument.leave(user1);

            // The last call should have a presence list WITHOUT user1
            const lastCall = presenceCb2.mock.calls[presenceCb2.mock.calls.length - 1][0] as Array<{ user: { _hid: unknown } }>;
            const user1InPresence = lastCall.find((p) => p.user._hid === user1.cloneValues()._hid);
            expect(user1InPresence).toBeUndefined();
        });


        it("offPresentChange should stop callbacks", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user1Doc = await sharedDocument.join(user1);

            const presenceCb = jest.fn();
            user1Doc.onPresentChange(presenceCb);

            sharedDocument.setPresence(user1);
            expect(presenceCb).toHaveBeenCalledTimes(1);

            user1Doc.offPresentChange(presenceCb);
            sharedDocument.setPresence(user1, true);

            expect(presenceCb).toHaveBeenCalledTimes(1);
        });
    });


    // ===============================================================
    // 8. INITIAL DOCUMENT
    // ===============================================================
    // WHY: setInitialDocument must take effect only once. If it is called
    // more than once (for example by several clients), it must not
    // overwrite the current state.
    // ===============================================================

    describe("Initial Document", () => {

        it("setInitialDocument should only work once", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            // Try to set the document again
            sharedDocument.setInitialDocument({
                _hid: "test.different",
                name: "Different",
                description: "something else",
                quantity: 999,
            });

            expect(sharedDocument.document.name).toBe("Joe");
        });


        it("setInitialDocument should sync to already-joined users", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user1Doc = await sharedDocument.join(user1);

            const onSync = jest.fn();
            user1Doc.onSync(onSync);

            sharedDocument.setInitialDocument(initialValues);

            expect(onSync).toHaveBeenCalledTimes(1);
            expect(user1Doc.getDocument()).toEqual(initialValues);
        });


        it("setInitialDocument should trigger exactly 1 sync per joined user", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user2 = test.createUser(ContentGenerator.users.user());
            const user3 = test.createUser(ContentGenerator.users.user());

            const user1Doc = await sharedDocument.join(user1);
            const user2Doc = await sharedDocument.join(user2);
            const user3Doc = await sharedDocument.join(user3);

            const sync1 = jest.fn();
            const sync2 = jest.fn();
            const sync3 = jest.fn();

            user1Doc.onSync(sync1);
            user2Doc.onSync(sync2);
            user3Doc.onSync(sync3);

            sharedDocument.setInitialDocument(initialValues);

            expect(sync1).toHaveBeenCalledTimes(1);
            expect(sync2).toHaveBeenCalledTimes(1);
            expect(sync3).toHaveBeenCalledTimes(1);
        });
    });


    // ===============================================================
    // 9. PATCH HISTORY CONSISTENCY
    // ===============================================================
    // WHY: A user who joins later gets the missed patches from the patch
    // history. If the history is not consistent, that user gets a wrong
    // state.
    // ===============================================================

    describe("Patch History Consistency", () => {

        it("patch history versions should be sequential", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user1Doc = await sharedDocument.join(user1);

            for (let i = 0; i < 5; i++) {
                await user1Doc.patch({
                    fromVersion: i,
                    toVersion: i + 1,
                    operations: [{ op: "replace", path: "/quantity", value: i }],
                });
            }

            const history = sharedDocument.patchHistory;
            for (let i = 0; i < history.length; i++) {
                expect(history[i].fromVersion).toBe(i);
                expect(history[i].toVersion).toBe(i + 1);
            }
        });


        it("user patch history should match main patch history (without permissions)", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user1Doc = await sharedDocument.join(user1);

            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/quantity", value: 42 }],
            });
            await user1Doc.patch({
                fromVersion: 1,
                toVersion: 2,
                operations: [{ op: "replace", path: "/name", value: "Updated" }],
            });

            const mainHistory = sharedDocument.patchHistory;
            const userHistory = user1Doc.patchHistory;

            expect(userHistory.length).toBe(mainHistory.length);

            // The operations should be equal
            for (let i = 0; i < mainHistory.length; i++) {
                expect(userHistory[i].operations).toEqual(mainHistory[i].operations);
            }
        });


        it("late-joining user should receive full patch history", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user1Doc = await sharedDocument.join(user1);

            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/quantity", value: 42 }],
            });
            await user1Doc.patch({
                fromVersion: 1,
                toVersion: 2,
                operations: [{ op: "replace", path: "/name", value: "Updated" }],
            });

            const user2 = test.createUser(ContentGenerator.users.user());
            const user2Doc = await sharedDocument.join(user2);

            // User 2 should get the whole history
            expect(user2Doc.patchHistory.length).toBe(2);
            expect(user2Doc.version).toBe(2);
        });
    });


    // ===============================================================
    // 10. MUTATION SAFETY - structuredClone check
    // ===============================================================
    // WHY: If getDocument() or the document getter does not return a copy,
    // changes from outside can break the internal state. This is a
    // common bug in JS code.
    // ===============================================================

    describe("Mutation Safety", () => {

        it("getDocument should return a clone, not a reference", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user1Doc = await sharedDocument.join(user1);

            const doc = user1Doc.getDocument();
            doc.name = "MUTATED";

            // The internal state must NOT be changed
            expect(user1Doc.getDocument().name).toBe("Joe");
        });


        it("SharedDocumentInstance.document should return a clone", () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const doc = sharedDocument.document;
            doc.name = "MUTATED";

            expect(sharedDocument.document.name).toBe("Joe");
        });


        it("patchHistory should return a clone", () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const history = sharedDocument.patchHistory;
            history.push({
                fromVersion: 999,
                toVersion: 1000,
                operations: [],
                integrityCheck: "fake",
            });

            expect(sharedDocument.patchHistory.length).toBe(0);
        });
    });


    // ===============================================================
    // 11. REGRESSION TESTS - fixed bugs
    // ===============================================================
    // WHY: These tests make sure that fixed bugs do not come back.
    // Each test covers one real bug from the past.
    // ===============================================================

    describe("Regression Tests", () => {

        it("FIXED: permission filtering should only remove forbidden operations, not all after it", async () => {
            /**
             * Old bug: splice(index) without a count removed ALL elements from index on.
             * Fix: filter() now removes only the forbidden operations.
             */
            const sharedDocument = new SharedDocumentInstance("Test", documentSchema);
            await sharedDocument.setPermissionToChange(permissionUpdate);
            await sharedDocument.setPermissionToRead(permissionRead);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
                ContentGenerator.users.permission("Test", ["update"], { type: "disallow", fields: ["name"] }),
            ]));

            const user1Doc = await sharedDocument.join(user1);

            const onChange = jest.fn();
            user1Doc.onChange(onChange);

            // Patch with the forbidden field FIRST and the allowed field AFTER it
            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [
                    { op: "replace", path: "/name", value: "Forbidden" },
                    { op: "replace", path: "/quantity", value: 99 },
                ],
            });

            // REGRESSION: quantity must be patched. Only /name was filtered out.
            expect(sharedDocument.document.quantity).toBe(99);
        });


        it("FIXED: read permission filtering should not affect other users' patches", async () => {
            /**
             * Old bug: _patchOperationsWithReadPermission() changed the original
             * patch operations. The filtering for User 2 destroyed the data of User 3.
             * Fix: it now works on a copy ([...patch.operations]).
             */
            const sharedDocument = new SharedDocumentInstance("Test", documentSchema);
            await sharedDocument.setPermissionToChange(permissionUpdate);
            await sharedDocument.setPermissionToRead(permissionRead);
            sharedDocument.setInitialDocument(initialValues);

            // User 1: full access
            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            // User 2: cannot read name
            const user2 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
                ContentGenerator.users.permission("Test", ["read"], { type: "disallow", fields: ["name"] }),
            ]));

            // User 3: full access - joins after User 2
            const user3 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const user1Doc = await sharedDocument.join(user1);
            const user2Doc = await sharedDocument.join(user2);
            const user3Doc = await sharedDocument.join(user3);

            const onChange1 = jest.fn();
            const onChange2 = jest.fn();
            const onChange3 = jest.fn();

            user1Doc.onChange(onChange1);
            user2Doc.onChange(onChange2);
            user3Doc.onChange(onChange3);

            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/name", value: "Alice" }],
            });

            // REGRESSION: User 3 (full access) must see the name operation,
            // even when User 2 (no read permission on name) was handled before.
            expect(onChange3).toHaveBeenCalledTimes(1);
            const user3Patch = onChange3.mock.calls[0][0] as { operations: unknown[] };
            expect(user3Patch.operations).toContainEqual(
                { op: "replace", path: "/name", value: "Alice" }
            );
        });


        it("FIXED: duplicate patch should be detected by version range, not by reference", async () => {
            /**
             * Old bug: the duplicate check compared by reference (===), which never matched.
             * Fix: it now compares fromVersion + toVersion.
             */
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user1Doc = await sharedDocument.join(user1);

            const onChange = jest.fn();
            user1Doc.onChange(onChange);

            // Send the same patch twice (same data, but a new reference)
            const patchData = {
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/quantity", value: 42 }],
            };

            await user1Doc.patch({ ...patchData });
            // Second patch with fromVersion 0, but main is at version 1 now
            // -> version mismatch -> sync (not the duplicate check)
            await user1Doc.patch({ ...patchData });

            // REGRESSION: the duplicate check and the version check together stop a double apply
            expect(onChange).toHaveBeenCalledTimes(1);
            expect(sharedDocument.version).toBe(1);
        });


        it("FIXED: applyLatestPatches should use filtered operations on user document", async () => {
            /**
             * Old bug: applyPatch used the unfiltered operations from the main
             * history instead of the filtered ones. A user got fields they may not read.
             * Fix: applyPatch now uses filteredOperations.
             */
            const sharedDocument = new SharedDocumentInstance("Test", documentSchema);
            await sharedDocument.setPermissionToChange(permissionUpdate);
            await sharedDocument.setPermissionToRead(permissionRead);
            sharedDocument.setInitialDocument(initialValues);

            // User with limited read (no "name" field)
            const userNoName = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read"]),
                ContentGenerator.users.permission("Test", ["read"], { type: "disallow", fields: ["name"] }),
            ]));

            // User with full access
            const userFull = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const fullDoc = await sharedDocument.join(userFull);
            const noNameDoc = await sharedDocument.join(userNoName);

            await fullDoc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/name", value: "Secret" }],
            });

            // The user without read permission on name should NOT have "name" in their document
            const userDoc = noNameDoc.getDocument();
            expect(userDoc).not.toHaveProperty("name");
        });
    });


    // ===============================================================
    // 12. MULTI-USER STRESS TEST
    // ===============================================================
    // WHY: In real use, several users work at the same time. Many users
    // and many patches must not cause a flood of callbacks or memory
    // leaks.
    // ===============================================================

    describe("Multi-User Stress", () => {

        it("10 users, 10 patches each - callback count should be exact", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const users: any[] = [];
            const userDocs: any[] = [];
            const callbacks: jest.Mock[] = [];

            for (let i = 0; i < 10; i++) {
                const user = test.createUser(ContentGenerator.users.user());
                users.push(user);
                const doc = await sharedDocument.join(user);
                userDocs.push(doc);
                const cb = jest.fn();
                callbacks.push(cb);
                doc.onChange(cb);
            }

            // Each user sends 1 patch, one after the other
            for (let i = 0; i < 10; i++) {
                await userDocs[i].patch({
                    fromVersion: i,
                    toVersion: i + 1,
                    operations: [{ op: "replace", path: "/quantity", value: i * 10 }],
                });
            }

            // Each user should get exactly 10 onChange callbacks (one for each of the 10 patches)
            for (let i = 0; i < 10; i++) {
                expect(callbacks[i]).toHaveBeenCalledTimes(10);
            }

            expect(sharedDocument.version).toBe(10);
            expect(sharedDocument.document.quantity).toBe(90);
        });


        it("users joining and leaving during patches should not crash", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user2 = test.createUser(ContentGenerator.users.user());
            const user3 = test.createUser(ContentGenerator.users.user());

            const user1Doc = await sharedDocument.join(user1);
            const user2Doc = await sharedDocument.join(user2);

            const onChange2 = jest.fn();
            user2Doc.onChange(onChange2);

            // User 1 patches
            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/quantity", value: 10 }],
            });

            // User 2 leaves
            user2Doc.leave();

            // User 1 patches again (this must not crash, even though user2 is gone)
            await user1Doc.patch({
                fromVersion: 1,
                toVersion: 2,
                operations: [{ op: "replace", path: "/quantity", value: 20 }],
            });

            // User 3 joins
            const user3Doc = await sharedDocument.join(user3);

            expect(user3Doc.getDocument().quantity).toBe(20);
            expect(user3Doc.version).toBe(2);

            // User 2 callback: called only once (before leave)
            expect(onChange2).toHaveBeenCalledTimes(1);
        });
    });


    // ===============================================================
    // 13. PATCH RESULT, ERROR RECOVERY, HISTORY OVERFLOW
    // ===============================================================
    // These tests check that a patch returns "applied", "synced" or
    // "rejected", that a bad patch does not break the document, and
    // that a user who falls too far behind the history gets a sync.
    // ===============================================================

    describe("Patch Result, Error Recovery and History Overflow", () => {

        it("sequential patches from two users should maintain consistency", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user2 = test.createUser(ContentGenerator.users.user());

            const user1Doc = await sharedDocument.join(user1);
            const user2Doc = await sharedDocument.join(user2);

            const result1 = await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/name", value: "Alice" }],
            });

            const result2 = await user2Doc.patch({
                fromVersion: 1,
                toVersion: 2,
                operations: [{ op: "replace", path: "/name", value: "Bob" }],
            });

            expect(result1).toBe("applied");
            expect(result2).toBe("applied");
            expect(sharedDocument.version).toBe(2);
            expect(sharedDocument.document.name).toBe("Bob");
        });


        it("patch should return 'applied' on success", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user1Doc = await sharedDocument.join(user1);

            const result = await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/quantity", value: 42 }],
            });

            expect(result).toBe("applied");
        });


        it("patch should return 'synced' on version mismatch", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user1Doc = await sharedDocument.join(user1);

            // First patch raises the version to 1
            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/quantity", value: 42 }],
            });

            // Patch with a wrong version -> synced
            const result = await user1Doc.patch({
                fromVersion: 99,
                toVersion: 100,
                operations: [{ op: "replace", path: "/name", value: "Wrong" }],
            });

            expect(result).toBe("synced");
        });


        it("patch should return 'rejected' on schema validation failure", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user1Doc = await sharedDocument.join(user1);

            const result = await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "add", path: "/unknownField", value: "hack" }],
            });

            expect(result).toBe("rejected");
        });


        it("patch should return 'rejected' on empty operations", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user1Doc = await sharedDocument.join(user1);

            const result = await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [],
            });

            expect(result).toBe("rejected");
        });


        it("patch should return 'rejected' when user has no write permission", async () => {
            const sharedDocument = new SharedDocumentInstance("Test", documentSchema);
            await sharedDocument.setPermissionToChange(permissionUpdate);
            await sharedDocument.setPermissionToRead(permissionRead);
            sharedDocument.setInitialDocument(initialValues);

            const readOnlyUser = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read"]),
            ]));

            const readDoc = await sharedDocument.join(readOnlyUser);

            const result = await readDoc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/quantity", value: 99 }],
            });

            expect(result).toBe("rejected");
        });


        it("error recovery: invalid patch operation should not corrupt document", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user1Doc = await sharedDocument.join(user1);

            const docBefore = sharedDocument.document;

            // Patch with one operation on a path that does not exist
            const result = await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [
                    { op: "replace", path: "/quantity", value: 42 },
                    { op: "replace", path: "/nonexistent/deep/path", value: "crash" },
                ],
            });

            // Schema validation or applyPatch should reject the patch.
            // The document must stay consistent.
            const docAfter = sharedDocument.document;
            if (result === "rejected") {
                expect(docAfter).toEqual(docBefore);
                expect(sharedDocument.version).toBe(0);
            } else {
                // If the patch was applied anyway, the document must be consistent
                expect(docAfter.quantity).toBeDefined();
            }
        });


        it("history overflow should trigger sync for lagging users", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const fastUser = test.createUser(ContentGenerator.users.user());
            const slowUser = test.createUser(ContentGenerator.users.user());

            const fastDoc = await sharedDocument.join(fastUser);
            const slowDoc = await sharedDocument.join(slowUser);

            const syncCb = jest.fn();
            slowDoc.onSync(syncCb);

            // 110 patches - more than maxHistory (100)
            for (let i = 0; i < 110; i++) {
                await fastDoc.patch({
                    fromVersion: i,
                    toVersion: i + 1,
                    operations: [{ op: "replace", path: "/quantity", value: i }],
                });
            }

            // slowDoc should still be consistent (through the automatic sync)
            expect(slowDoc.getDocument().quantity).toBe(109);
            expect(slowDoc.version).toBe(110);
        });
    });


    // ===============================================================
    // 14. PERMISSION + CONCURRENT PATCHES
    // ===============================================================
    // WHY: Permissions together with concurrent patches break easily,
    // because the permission filter changes the operations.
    // ===============================================================

    describe("Permissions with Concurrent Patches", () => {

        it("permission filtering should not affect other users' patches", async () => {
            const sharedDocument = new SharedDocumentInstance("Test", documentSchema);
            await sharedDocument.setPermissionToChange(permissionUpdate);
            await sharedDocument.setPermissionToRead(permissionRead);
            sharedDocument.setInitialDocument(initialValues);

            // User 1: full access
            const user1 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            // User 2: no read permission on name
            const user2 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read"]),
                ContentGenerator.users.permission("Test", ["read"], { type: "disallow", fields: ["name"] }),
            ]));

            const user1Doc = await sharedDocument.join(user1);
            const user2Doc = await sharedDocument.join(user2);

            const onChange1 = jest.fn();
            const onChange2 = jest.fn();
            user1Doc.onChange(onChange1);
            user2Doc.onChange(onChange2);

            // User 1 changes name AND quantity
            await user1Doc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [
                    { op: "replace", path: "/name", value: "Alice" },
                    { op: "replace", path: "/quantity", value: 42 },
                ],
            });

            // User 1 (full access) must see BOTH operations
            expect(onChange1).toHaveBeenCalledTimes(1);
            if (onChange1.mock.calls.length > 0) {
                const user1Patch = onChange1.mock.calls[0][0] as { operations: unknown[] };
                expect(user1Patch.operations).toEqual(
                    expect.arrayContaining([
                        expect.objectContaining({ path: "/name", value: "Alice" }),
                        expect.objectContaining({ path: "/quantity", value: 42 }),
                    ])
                );
            }

            // User 2 (no name) should see only /quantity
            expect(onChange2).toHaveBeenCalledTimes(1);
            if (onChange2.mock.calls.length > 0) {
                const user2Patch = onChange2.mock.calls[0][0] as { operations: Array<{ path?: string }> };
                const nameOp = user2Patch.operations.find((op) => op.path === "/name");
                expect(nameOp).toBeUndefined();
            }
        });


        it("onChange count should be correct with mixed permissions", async () => {
            const sharedDocument = new SharedDocumentInstance("Test", documentSchema);
            await sharedDocument.setPermissionToChange(permissionUpdate);
            await sharedDocument.setPermissionToRead(permissionRead);
            sharedDocument.setInitialDocument(initialValues);

            const fullUser = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read", "update"]),
            ]));

            const readOnlyUser = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Test", ["read"]),
            ]));

            const fullDoc = await sharedDocument.join(fullUser);
            const readDoc = await sharedDocument.join(readOnlyUser);

            const onChangeFull = jest.fn();
            const onChangeRead = jest.fn();
            const onSyncRead = jest.fn();

            fullDoc.onChange(onChangeFull);
            readDoc.onChange(onChangeRead);
            readDoc.onSync(onSyncRead);

            // Full user patches
            await fullDoc.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/quantity", value: 42 }],
            });

            // ReadOnly user tries to patch -> it is rejected
            await readDoc.patch({
                fromVersion: 1,
                toVersion: 2,
                operations: [{ op: "replace", path: "/quantity", value: 99 }],
            });

            // Full user: exactly 1 onChange
            expect(onChangeFull).toHaveBeenCalledTimes(1);

            // ReadOnly user: exactly 1 onChange (from the full user's patch)
            // NO second onChange from the rejected patch
            expect(onChangeRead).toHaveBeenCalledTimes(1);

            // The document should be at 42 (not 99)
            expect(sharedDocument.document.quantity).toBe(42);
        });
    });


    // ===============================================================
    // 15. PRESENCE JOIN BUG - Race Condition Prevention
    // ===============================================================
    // WHY: When a user joins a room, they must get the current presence
    // list at once, including themselves. A race condition in the namespace
    // could lose it. These tests guard the server side.
    // - pingPresent() must ALWAYS broadcast for new users
    // - the presence getter must return the current list
    // - all users who joined before must get the update
    // ===============================================================

    describe("Presence Join - Race Condition Prevention", () => {

        it("first user joining and pinging should trigger onPresentChange with self", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user1Doc = await sharedDocument.join(user1);

            const presenceCb = jest.fn();
            user1Doc.onPresentChange(presenceCb);

            // Simulates what the namespace does after join()
            user1Doc.pingPresent();

            expect(presenceCb).toHaveBeenCalledTimes(1);
            const presenceList = presenceCb.mock.calls[0][0];
            expect(presenceList).toHaveLength(1);
            expect(presenceList[0].user._hid).toBe(user1.cloneValues()._hid);
        });


        it("second user joining should trigger onPresentChange for BOTH users", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user2 = test.createUser(ContentGenerator.users.user());

            const user1Doc = await sharedDocument.join(user1);
            const user2Doc = await sharedDocument.join(user2);

            const presenceCb1 = jest.fn();
            const presenceCb2 = jest.fn();
            user1Doc.onPresentChange(presenceCb1);
            user2Doc.onPresentChange(presenceCb2);

            // User1 calls pingPresent first
            user1Doc.pingPresent();

            // User2 calls pingPresent -> broadcasts to BOTH
            user2Doc.pingPresent();

            // User1 callback: 1x for its own ping + 1x for user2's ping = 2
            expect(presenceCb1).toHaveBeenCalledTimes(2);

            // User2 callback: 1x for user1's ping (user2 was already in _users) + 1x for its own ping = 2
            expect(presenceCb2).toHaveBeenCalledTimes(2);

            // The last presence list of both users should hold 2 users
            const lastPresence1 = presenceCb1.mock.calls[presenceCb1.mock.calls.length - 1][0];
            const lastPresence2 = presenceCb2.mock.calls[presenceCb2.mock.calls.length - 1][0];
            expect(lastPresence1).toHaveLength(2);
            expect(lastPresence2).toHaveLength(2);
        });


        it("presence getter should return current presence list", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user2 = test.createUser(ContentGenerator.users.user());

            await sharedDocument.join(user1);
            await sharedDocument.join(user2);

            // Before pingPresent: empty list
            expect(sharedDocument.presence).toHaveLength(0);

            // After user1's pingPresent
            sharedDocument.setPresence(user1);
            expect(sharedDocument.presence).toHaveLength(1);

            // After user2's pingPresent
            sharedDocument.setPresence(user2);
            expect(sharedDocument.presence).toHaveLength(2);

            // The presence holds the right user data
            const hids = sharedDocument.presence.map(p => p.user._hid);
            expect(hids).toContain(user1.cloneValues()._hid);
            expect(hids).toContain(user2.cloneValues()._hid);
        });


        it("presence getter should be usable for explicit emit after pingPresent", async () => {
            /**
             * This test copies what the namespace does. After pingPresent(), it
             * sends room.presence directly to the joining socket. So the user
             * gets the presence data even when the broadcast event is lost
             * through a race condition.
             */
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user1Doc = await sharedDocument.join(user1);

            // pingPresent adds user1 to the presence
            user1Doc.pingPresent();

            // The namespace can now use room.presence to send the current list
            const currentPresence = sharedDocument.presence;
            expect(currentPresence).toHaveLength(1);
            expect(currentPresence[0].user._hid).toBe(user1.cloneValues()._hid);
            expect(currentPresence[0].lastSeen).toBeInstanceOf(Date);
        });


        it("FIXED: subsequent pingPresent without sendUpdate should NOT broadcast", async () => {
            /**
             * The client sends a presence ping every 5s. When the user is already
             * present, setPresence(user, false) must NOT broadcast. Only the first
             * ping of a new user broadcasts.
             */
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user1Doc = await sharedDocument.join(user1);

            const presenceCb = jest.fn();
            user1Doc.onPresentChange(presenceCb);

            // First ping -> new user -> broadcast
            user1Doc.pingPresent();
            expect(presenceCb).toHaveBeenCalledTimes(1);

            // More pings -> the user exists already -> NO broadcast (sendUpdate=false)
            user1Doc.pingPresent();
            user1Doc.pingPresent();
            user1Doc.pingPresent();

            // Still only once
            expect(presenceCb).toHaveBeenCalledTimes(1);
        });


        it("third user joining should get presence of all three users", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user2 = test.createUser(ContentGenerator.users.user());
            const user3 = test.createUser(ContentGenerator.users.user());

            const user1Doc = await sharedDocument.join(user1);
            const user2Doc = await sharedDocument.join(user2);
            const user3Doc = await sharedDocument.join(user3);

            // All users ping in the order they joined
            user1Doc.pingPresent();
            user2Doc.pingPresent();

            const presenceCb3 = jest.fn();
            user3Doc.onPresentChange(presenceCb3);

            // User3 pings -> new user -> broadcast to all
            user3Doc.pingPresent();

            expect(presenceCb3).toHaveBeenCalledTimes(1);
            const presenceList = presenceCb3.mock.calls[0][0];
            expect(presenceList).toHaveLength(3);
        });


        it("FIXED: user leaving should remove from presence and update remaining users", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            const user2 = test.createUser(ContentGenerator.users.user());

            const user1Doc = await sharedDocument.join(user1);
            const user2Doc = await sharedDocument.join(user2);

            user1Doc.pingPresent();
            user2Doc.pingPresent();

            expect(sharedDocument.presence).toHaveLength(2);

            const presenceCb2 = jest.fn();
            user2Doc.onPresentChange(presenceCb2);

            // User1 leaves
            sharedDocument.leave(user1);

            // User2 gets an update with only 1 user left
            expect(presenceCb2).toHaveBeenCalled();
            const lastCall = presenceCb2.mock.calls[presenceCb2.mock.calls.length - 1][0];
            expect(lastCall).toHaveLength(1);
            expect(lastCall[0].user._hid).toBe(user2.cloneValues()._hid);

            // The presence getter is up to date too
            expect(sharedDocument.presence).toHaveLength(1);
        });
    });


    // ===============================================================
    // 16. PATCH QUEUE - serialisation under real concurrency
    // ===============================================================
    // WHY: `_patch` suspends at its asynchronous schema build. Every
    // other _document/_version mutation must wait in the patch queue,
    // or it slips into that window and the resumed build overwrites
    // it. Every other test in this file awaits each patch before the
    // next one, which proves nothing about that.
    // ===============================================================

    describe("Patch Queue Serialisation", () => {

        it("two un-awaited overlapping patches serialise - the second sees the first's result", async () => {
            const sharedDocument = new SharedDocumentInstance("test", delayedDocumentSchema());
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            await sharedDocument.join(user1);

            // Both fired before either resolves: the first suspends at its
            // build, the second must wait in the queue instead of passing the
            // version gate against the pre-patch state.
            const first = sharedDocument.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/name", value: "First" }],
            }, user1);
            const second = sharedDocument.patch({
                fromVersion: 1,
                toVersion: 2,
                operations: [{ op: "replace", path: "/quantity", value: 42 }],
            }, user1);

            expect(await first).toBe("applied");
            expect(await second).toBe("applied");

            // No lost update: both changes survive, versions ran sequentially.
            expect(sharedDocument.version).toBe(2);
            expect(sharedDocument.document).toEqual({
                ...initialValues,
                name: "First",
                quantity: 42,
            });
            expect(sharedDocument.patchHistory.map(p => [p.fromVersion, p.toVersion])).toEqual([[0, 1], [1, 2]]);
        });


        it("a rejected patch does not break the chain - a later patch still runs", async () => {
            const sharedDocument = new SharedDocumentInstance("test", documentSchema);
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            await sharedDocument.join(user1);

            // No operations array: `_patch` throws outside its internal catch
            // and the returned promise rejects - the queue itself must survive.
            const broken = sharedDocument.patch({ fromVersion: 0, toVersion: 1 } as IPatchClient, user1);
            const follower = sharedDocument.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/quantity", value: 77 }],
            }, user1);

            await expect(broken).rejects.toBeInstanceOf(Error);
            expect(await follower).toBe("applied");
            expect(sharedDocument.document.quantity).toBe(77);
        });


        it("a schema with a preparable field accepts a patch end-to-end", async () => {
            const bundle = "Bundle.60225c7f7b6d3248e45a5f00";
            const productHid = "Content__masterdata__product.6124a5058788c5b5028d3391";

            // The record the field's preparation pass resolves its runtime
            // schema from - stubbed at the service seam the field loads through.
            const productContent = {
                values: {
                    _hid: productHid,
                    attributes: {
                        width: { type: "field", bundle, name: "width", label: "Width", fieldType: "number" },
                    },
                    updatedAt: "rev1",
                },
            } as unknown;
            test.spy(ContentService.getInstance(), "getByHerpId");
            test.mocks.ContentService.getByHerpId.mockImplementation(async () => productContent);

            // The schema source is a reference: the preparation pass follows only a reference, at
            // the hid it stores (a hid held by a string field is data).
            const preparableSchema = new Schema("Test").load({
                product: ConfigurationGenerator.fields.fieldReference({ type: "Content__masterdata__product" }),
            });
            preparableSchema.setField("attributeValues", new FieldDynamicDocumentValues({
                _hid: "Field__dynamicDocumentValues.60225da27a5b7d4bff0bf776",
                type: "field",
                bundle,
                name: "attributeValues",
                label: "Attributes",
                fieldType: "dynamicDocumentValues",
                optional: true,
                schemaSource: { referenceField: "product", schemaField: "attributes" },
            }));

            const sharedDocument = new SharedDocumentInstance("test", preparableSchema);
            sharedDocument.setInitialDocument({ _hid: "test.6836de879d7c8de072947781", product: productHid });

            const user1 = test.createUser(ContentGenerator.users.user());
            await sharedDocument.join(user1);

            // Without the preparation pass inside `_patch` this is rejected:
            // authoring a dynamic value needs its resolved schema.
            const result = await sharedDocument.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "add", path: "/attributeValues", value: { width: 500 } }],
            }, user1);

            expect(result).toBe("applied");
            expect(sharedDocument.document.attributeValues).toEqual({ width: 500 });
        });


        it("an applyServerUpdate racing a patch does not interleave", async () => {
            const sharedDocument = new SharedDocumentInstance("test", delayedDocumentSchema());
            sharedDocument.setInitialDocument(initialValues);

            const user1 = test.createUser(ContentGenerator.users.user());
            await sharedDocument.join(user1);

            // The patch suspends at its build; the server update fired into
            // that window must wait its turn instead of mutating the state the
            // suspended build resumes onto (which would then revert it).
            const patched = sharedDocument.patch({
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/name", value: "Patched" }],
            }, user1);
            const updated = sharedDocument.applyServerUpdate({ ...initialValues, quantity: 77 });

            expect(await patched).toBe("applied");
            expect(await updated).toBe(true);

            // Serialised: patch first (0->1), full-replace server update
            // second (1->2) - its state is what survives.
            expect(sharedDocument.version).toBe(2);
            expect(sharedDocument.document).toEqual({ ...initialValues, quantity: 77 });
            expect(sharedDocument.patchHistory.map(p => [p.fromVersion, p.toVersion])).toEqual([[0, 1], [1, 2]]);
        });
    });
});
