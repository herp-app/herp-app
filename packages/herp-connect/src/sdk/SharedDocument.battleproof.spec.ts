const { jest } = import.meta;
import SharedDocument from "./SharedDocument.js";
import crypto from "crypto";

// ─── Helpers ────────────────────────────────────────────────────────

function stableStringify(value: unknown): string {
    const seen = new WeakSet<object>();
    const sort = (v: any): any => {
        if (v === null || typeof v !== "object") return v;
        if (seen.has(v)) return "[Circular]";
        seen.add(v);
        if (Array.isArray(v)) return v.map(sort);
        const out: Record<string, any> = {};
        for (const key of Object.keys(v).sort()) {
            out[key] = sort(v[key]);
        }
        return out;
    };
    return JSON.stringify(sort(value));
}

function hashDocument(doc: unknown): string {
    return crypto.createHash("sha256").update(stableStringify(doc)).digest("hex");
}

// ─── Mock Socket ────────────────────────────────────────────────────

class MockSocket {
    private _listeners: Map<string, Set<Function>> = new Map();
    public emitted: Array<{ event: string; args: any[] }> = [];
    public connected: boolean = true;

    on(event: string, callback: Function) {
        if (!this._listeners.has(event)) this._listeners.set(event, new Set());
        this._listeners.get(event)!.add(callback);
    }

    off(event: string, callback: Function) {
        this._listeners.get(event)?.delete(callback);
    }

    emit(event: string, ...args: any[]) {
        this.emitted.push({ event, args });
    }

    disconnect() {
        this.connected = false;
    }

    // Test helpers
    trigger(event: string, ...args: any[]) {
        for (const cb of this._listeners.get(event) || []) {
            (cb as any)(...args);
        }
    }

    getEmitted(event: string) {
        return this.emitted.filter((e) => e.event === event);
    }

    clearEmitted() {
        this.emitted = [];
    }

    listenerCount(event: string): number {
        return this._listeners.get(event)?.size || 0;
    }
}

// ─── Setup Factory ──────────────────────────────────────────────────

interface TestDoc {
    name: string;
    count: number;
}

function createSetup(options?: Record<string, any>) {
    const socket = new MockSocket();
    const connector = {
        websocket: { connect: () => socket },
    } as any;
    const doc = new SharedDocument<TestDoc>("/test", connector, options);
    return { socket, doc };
}

function initDocument(socket: MockSocket, document: TestDoc, version = 0) {
    socket.trigger("document-init", { version, document });
}

function sendPatch(socket: MockSocket, fromVersion: number, toVersion: number, fromDoc: TestDoc, toDoc: TestDoc) {
    const operations = [];
    for (const key of Object.keys(toDoc)) {
        if ((toDoc as any)[key] !== (fromDoc as any)[key]) {
            operations.push({ op: "replace", path: `/${key}`, value: (toDoc as any)[key] });
        }
    }
    const integrityCheck = hashDocument(toDoc);
    socket.trigger("document-patch", {
        fromVersion,
        toVersion,
        operations,
        integrityCheck,
    });
}


// ─── Tests ──────────────────────────────────────────────────────────

describe("SharedDocument Client Battle Proof Tests", () => {

    // ────────────────────────────────────────────────────────────────
    // 1. Callback Counting
    // ────────────────────────────────────────────────────────────────
    describe("Callback Counting", () => {

        it("onChange should be called exactly once per document-init", () => {
            const { socket, doc } = createSetup();
            const callback = jest.fn();
            doc.onChange(callback);

            initDocument(socket, { name: "test", count: 0 });

            expect(callback).toHaveBeenCalledTimes(1);
            expect(callback).toHaveBeenCalledWith({ name: "test", count: 0 });
        });

        it("onChange should be called exactly once per sync-2", () => {
            const { socket, doc } = createSetup();
            const callback = jest.fn();
            doc.onChange(callback);

            socket.trigger("sync-2", { version: 3, document: { name: "synced", count: 10 } });

            expect(callback).toHaveBeenCalledTimes(1);
            expect(callback).toHaveBeenCalledWith({ name: "synced", count: 10 });
        });

        it("onChange should be called exactly once per valid document-patch", () => {
            const { socket, doc } = createSetup();
            const callback = jest.fn();
            doc.onChange(callback);

            const initialDoc = { name: "test", count: 0 };
            initDocument(socket, initialDoc);
            callback.mockClear();

            const newDoc = { name: "updated", count: 0 };
            sendPatch(socket, 0, 1, initialDoc, newDoc);

            expect(callback).toHaveBeenCalledTimes(1);
        });

        it("onChange should NOT be called for already-applied patches", () => {
            const { socket, doc } = createSetup();
            const callback = jest.fn();
            doc.onChange(callback);

            const initialDoc = { name: "test", count: 0 };
            initDocument(socket, initialDoc);
            callback.mockClear();

            // Simulate: client already at version 1 with the same document
            const newDoc = { name: "updated", count: 0 };
            sendPatch(socket, 0, 1, initialDoc, newDoc);
            callback.mockClear();

            // Same patch again (already applied because version matches)
            socket.trigger("document-patch", {
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/name", value: "updated" }],
                integrityCheck: hashDocument(newDoc),
            });

            // Already at version 1 with matching hash → silent return
            expect(callback).toHaveBeenCalledTimes(0);
        });

        it("onChange should NOT be called after offChange", () => {
            const { socket, doc } = createSetup();
            const callback = jest.fn();
            doc.onChange(callback);
            doc.offChange(callback);

            initDocument(socket, { name: "test", count: 0 });

            expect(callback).toHaveBeenCalledTimes(0);
        });

        it("onChange should NOT be called after leave", () => {
            const { socket, doc } = createSetup();
            const callback = jest.fn();
            doc.onChange(callback);
            doc.leave();

            initDocument(socket, { name: "test", count: 0 });

            expect(callback).toHaveBeenCalledTimes(0);
        });

        it("multiple onChange listeners should all be called exactly once", () => {
            const { socket, doc } = createSetup();
            const cb1 = jest.fn();
            const cb2 = jest.fn();
            const cb3 = jest.fn();
            doc.onChange(cb1);
            doc.onChange(cb2);
            doc.onChange(cb3);

            initDocument(socket, { name: "test", count: 0 });

            expect(cb1).toHaveBeenCalledTimes(1);
            expect(cb2).toHaveBeenCalledTimes(1);
            expect(cb3).toHaveBeenCalledTimes(1);
        });

        it("onPresenceChange should be called exactly once per presence-update", () => {
            const { socket, doc } = createSetup();
            const callback = jest.fn();
            doc.onPresenceChange(callback);

            const presence = [{ user: { _hid: "1", realName: "User 1" }, lastSeen: new Date() }];
            socket.trigger("presence-update", presence);

            expect(callback).toHaveBeenCalledTimes(1);
            expect(callback).toHaveBeenCalledWith(presence);
        });

        it("onLeave should be called exactly once during leave", () => {
            const { socket, doc } = createSetup();
            const callback = jest.fn();
            doc.onLeave(callback);

            initDocument(socket, { name: "test", count: 0 });
            doc.leave();

            expect(callback).toHaveBeenCalledTimes(1);
        });

        it("registering the same callback twice should not duplicate", () => {
            const { socket, doc } = createSetup();
            const callback = jest.fn();
            doc.onChange(callback);
            doc.onChange(callback); // Same reference

            initDocument(socket, { name: "test", count: 0 });

            expect(callback).toHaveBeenCalledTimes(1);
        });
    });


    // ────────────────────────────────────────────────────────────────
    // 2. Document Sync
    // ────────────────────────────────────────────────────────────────
    describe("Document Sync", () => {

        it("document-init should set document and version", () => {
            const { socket, doc } = createSetup();
            initDocument(socket, { name: "hello", count: 5 }, 3);

            expect(doc.document).toEqual({ name: "hello", count: 5 });
            expect(doc.version).toBe(3);
        });

        it("sync-2 should set document and version", () => {
            const { socket, doc } = createSetup();
            socket.trigger("sync-2", { version: 7, document: { name: "synced", count: 99 } });

            expect(doc.document).toEqual({ name: "synced", count: 99 });
            expect(doc.version).toBe(7);
        });

        it("sync-2 should overwrite previous document state", () => {
            const { socket, doc } = createSetup();
            initDocument(socket, { name: "old", count: 1 }, 2);
            socket.trigger("sync-2", { version: 5, document: { name: "new", count: 10 } });

            expect(doc.document).toEqual({ name: "new", count: 10 });
            expect(doc.version).toBe(5);
        });
    });


    // ────────────────────────────────────────────────────────────────
    // 3. Patch Handling
    // ────────────────────────────────────────────────────────────────
    describe("Patch Handling", () => {

        it("valid patch with matching version and hash should apply", () => {
            const { socket, doc } = createSetup();
            const initial = { name: "test", count: 0 };
            initDocument(socket, initial);

            const updated = { name: "patched", count: 0 };
            sendPatch(socket, 0, 1, initial, updated);

            expect(doc.document).toEqual(updated);
            expect(doc.version).toBe(1);
        });

        it("sequential patches should apply correctly", () => {
            const { socket, doc } = createSetup();
            const v0 = { name: "a", count: 0 };
            initDocument(socket, v0);

            const v1 = { name: "b", count: 0 };
            sendPatch(socket, 0, 1, v0, v1);

            const v2 = { name: "b", count: 5 };
            sendPatch(socket, 1, 2, v1, v2);

            const v3 = { name: "c", count: 10 };
            sendPatch(socket, 2, 3, v2, v3);

            expect(doc.document).toEqual(v3);
            expect(doc.version).toBe(3);
        });

        it("patch with wrong version should request sync", () => {
            const { socket, doc } = createSetup();
            initDocument(socket, { name: "test", count: 0 });
            socket.clearEmitted();

            // Send patch with fromVersion 5 but client is at version 0
            socket.trigger("document-patch", {
                fromVersion: 5,
                toVersion: 6,
                operations: [{ op: "replace", path: "/name", value: "new" }],
                integrityCheck: hashDocument({ name: "new", count: 0 }),
            });

            const syncRequests = socket.getEmitted("sync-1");
            expect(syncRequests.length).toBe(1);
            expect(doc.version).toBe(0); // Should NOT have changed
        });

        it("patch with wrong integrity hash should request sync", () => {
            const { socket, doc } = createSetup();
            initDocument(socket, { name: "test", count: 0 });
            socket.clearEmitted();

            socket.trigger("document-patch", {
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/name", value: "patched" }],
                integrityCheck: "wrong-hash",
            });

            const syncRequests = socket.getEmitted("sync-1");
            expect(syncRequests.length).toBe(1);
            expect(doc.version).toBe(0);
        });

        it("malformed patch operations should not crash and should request sync", () => {
            const { socket, doc } = createSetup();
            initDocument(socket, { name: "test", count: 0 });
            socket.clearEmitted();

            // Invalid operation path
            socket.trigger("document-patch", {
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/nonexistent/deep/path", value: "x" }],
                integrityCheck: "anything",
            });

            expect(doc.version).toBe(0);
            expect(doc.document).toEqual({ name: "test", count: 0 });
            const syncRequests = socket.getEmitted("sync-1");
            expect(syncRequests.length).toBe(1);
        });
    });


    // ────────────────────────────────────────────────────────────────
    // 4. Update Method (Client-side patches)
    // ────────────────────────────────────────────────────────────────
    describe("Update Method", () => {

        it("update should emit document-patch with correct operations", () => {
            const { socket, doc } = createSetup();
            initDocument(socket, { name: "test", count: 0 });
            socket.clearEmitted();

            doc.update({ name: "updated", count: 0 });

            const patches = socket.getEmitted("document-patch");
            expect(patches.length).toBe(1);
            expect(patches[0].args[0].fromVersion).toBe(0);
            expect(patches[0].args[0].toVersion).toBe(1);
            expect(patches[0].args[0].operations).toEqual(
                expect.arrayContaining([
                    expect.objectContaining({ op: "replace", path: "/name", value: "updated" }),
                ])
            );
        });

        it("update should not emit for identical documents", () => {
            const { socket, doc } = createSetup();
            initDocument(socket, { name: "test", count: 0 });
            socket.clearEmitted();

            doc.update({ name: "test", count: 0 });

            const patches = socket.getEmitted("document-patch");
            expect(patches.length).toBe(0);
        });

        it("update should optimistically increment version", () => {
            const { socket, doc } = createSetup();
            initDocument(socket, { name: "test", count: 0 });

            doc.update({ name: "v1", count: 0 });
            expect(doc.version).toBe(1);

            doc.update({ name: "v2", count: 0 });
            expect(doc.version).toBe(2);
        });

        it("update should not work after leave", () => {
            const { socket, doc } = createSetup();
            initDocument(socket, { name: "test", count: 0 });
            doc.leave();
            socket.clearEmitted();

            doc.update({ name: "should-not-work", count: 0 });

            const patches = socket.getEmitted("document-patch");
            expect(patches.length).toBe(0);
        });

        it("update should not work before document-init", () => {
            const { socket, doc } = createSetup();
            socket.clearEmitted();

            doc.update({ name: "no-init", count: 0 });

            const patches = socket.getEmitted("document-patch");
            expect(patches.length).toBe(0);
        });

        it("update should clone the document to prevent external mutation", () => {
            const { socket, doc } = createSetup();
            initDocument(socket, { name: "test", count: 0 });

            const externalDoc = { name: "updated", count: 5 };
            doc.update(externalDoc);

            // Mutate the external reference
            externalDoc.name = "mutated";

            // Internal document should NOT be affected
            expect(doc.document.name).toBe("updated");
        });
    });


    // ────────────────────────────────────────────────────────────────
    // 5. Leave Lifecycle
    // ────────────────────────────────────────────────────────────────
    describe("Leave Lifecycle", () => {

        it("leave should fire onLeave callbacks with current document", () => {
            const { socket, doc } = createSetup();
            const callback = jest.fn();
            doc.onLeave(callback);

            initDocument(socket, { name: "test", count: 42 });
            doc.leave();

            expect(callback).toHaveBeenCalledTimes(1);
            expect(callback).toHaveBeenCalledWith({ name: "test", count: 42 });
        });

        it("leave should disconnect the socket", () => {
            const { socket, doc } = createSetup();
            doc.leave();

            expect(socket.connected).toBe(false);
        });

        it("leave should remove socket event listeners", () => {
            const { socket, doc } = createSetup();

            const countBefore = {
                init: socket.listenerCount("document-init"),
                sync: socket.listenerCount("sync-2"),
                patch: socket.listenerCount("document-patch"),
                presence: socket.listenerCount("presence-update"),
            };

            // All handlers should be registered
            expect(countBefore.init).toBe(1);
            expect(countBefore.sync).toBe(1);
            expect(countBefore.patch).toBe(1);
            expect(countBefore.presence).toBe(1);

            doc.leave();

            expect(socket.listenerCount("document-init")).toBe(0);
            expect(socket.listenerCount("sync-2")).toBe(0);
            expect(socket.listenerCount("document-patch")).toBe(0);
            expect(socket.listenerCount("presence-update")).toBe(0);
        });

        it("leave should be idempotent", () => {
            const { socket, doc } = createSetup();
            const callback = jest.fn();
            doc.onLeave(callback);

            initDocument(socket, { name: "test", count: 0 });

            doc.leave();
            doc.leave(); // Second call should be a no-op
            doc.leave(); // Third call

            expect(callback).toHaveBeenCalledTimes(1);
        });

        it("leave should set isLeft flag", () => {
            const { socket, doc } = createSetup();
            expect(doc.isLeft).toBe(false);

            doc.leave();
            expect(doc.isLeft).toBe(true);
        });

        it("leave should clear presence", () => {
            const { socket, doc } = createSetup();
            socket.trigger("presence-update", [
                { user: { _hid: "1" }, lastSeen: new Date() },
            ]);
            expect(doc.presence.length).toBe(1);

            doc.leave();
            expect(doc.presence.length).toBe(0);
        });

        it("no callbacks should fire after leave", () => {
            const { socket, doc } = createSetup();
            const onChange = jest.fn();
            const onPresence = jest.fn();
            doc.onChange(onChange);
            doc.onPresenceChange(onPresence);

            initDocument(socket, { name: "test", count: 0 });
            onChange.mockClear();

            doc.leave();

            // Try triggering events after leave
            socket.trigger("document-init", { version: 1, document: { name: "x", count: 0 } });
            socket.trigger("sync-2", { version: 2, document: { name: "y", count: 0 } });
            socket.trigger("document-patch", {
                fromVersion: 0, toVersion: 1,
                operations: [{ op: "replace", path: "/name", value: "z" }],
                integrityCheck: "test",
            });
            socket.trigger("presence-update", [{ user: { _hid: "1" }, lastSeen: new Date() }]);

            expect(onChange).toHaveBeenCalledTimes(0);
            expect(onPresence).toHaveBeenCalledTimes(0);
        });
    });


    // ────────────────────────────────────────────────────────────────
    // 6. Presence System
    // ────────────────────────────────────────────────────────────────
    describe("Presence System", () => {

        it("presence-update should update presence getter", () => {
            const { socket, doc } = createSetup();
            const presence = [
                { user: { _hid: "1", realName: "Alice" }, lastSeen: new Date() },
                { user: { _hid: "2", realName: "Bob" }, lastSeen: new Date() },
            ];
            socket.trigger("presence-update", presence);

            expect(doc.presence).toEqual(presence);
        });

        it("offPresenceChange should stop callbacks", () => {
            const { socket, doc } = createSetup();
            const callback = jest.fn();
            doc.onPresenceChange(callback);
            doc.offPresenceChange(callback);

            socket.trigger("presence-update", []);

            expect(callback).toHaveBeenCalledTimes(0);
        });

        it("presence ping should be emitted when presence option is true", () => {
            jest.useFakeTimers();
            const { socket } = createSetup({ presence: true });

            jest.advanceTimersByTime(5000);
            const pings = socket.getEmitted("presence-ping");
            expect(pings.length).toBe(1);

            jest.advanceTimersByTime(5000);
            expect(socket.getEmitted("presence-ping").length).toBe(2);

            jest.useRealTimers();
        });

        it("presence ping should still be emitted when presence is false (presencePing defaults to true)", () => {
            jest.useFakeTimers();
            const { socket } = createSetup({ presence: false });

            jest.advanceTimersByTime(5000);
            const pings = socket.getEmitted("presence-ping");
            expect(pings.length).toBe(1);

            jest.useRealTimers();
        });

        it("presence ping should NOT be emitted when presencePing is explicitly false", () => {
            jest.useFakeTimers();
            const { socket } = createSetup({ presencePing: false });

            jest.advanceTimersByTime(15000);
            const pings = socket.getEmitted("presence-ping");
            expect(pings.length).toBe(0);

            jest.useRealTimers();
        });
    });


    // ────────────────────────────────────────────────────────────────
    // 7. LeaveWhenAlone
    // ────────────────────────────────────────────────────────────────
    describe("LeaveWhenAlone", () => {

        it("should leave after threshold of alone presence-updates", () => {
            const { socket, doc } = createSetup({ leaveWhenAlone: true });
            const leaveCb = jest.fn();
            doc.onLeave(leaveCb);
            initDocument(socket, { name: "test", count: 0 });

            const alonePresence = [{ user: { _hid: "me" }, lastSeen: new Date() }];

            // Send _waitAloneUpdateCalls presence updates while alone
            for (let i = 0; i <= SharedDocument._waitAloneUpdateCalls; i++) {
                socket.trigger("presence-update", alonePresence);
            }

            expect(doc.isLeft).toBe(true);
            expect(leaveCb).toHaveBeenCalledTimes(1);
        });

        it("should reset counter when other users join", () => {
            const { socket, doc } = createSetup({ leaveWhenAlone: true });
            initDocument(socket, { name: "test", count: 0 });

            const alonePresence = [{ user: { _hid: "me" }, lastSeen: new Date() }];
            const multiPresence = [
                { user: { _hid: "me" }, lastSeen: new Date() },
                { user: { _hid: "other" }, lastSeen: new Date() },
            ];

            // Almost reach the threshold
            for (let i = 0; i < SharedDocument._waitAloneUpdateCalls - 1; i++) {
                socket.trigger("presence-update", alonePresence);
            }
            expect(doc.isLeft).toBe(false);

            // Other user joins → counter resets
            socket.trigger("presence-update", multiPresence);

            // Now alone again - should need full threshold again
            for (let i = 0; i < SharedDocument._waitAloneUpdateCalls; i++) {
                socket.trigger("presence-update", alonePresence);
            }
            expect(doc.isLeft).toBe(false); // Not yet - need one more

            socket.trigger("presence-update", alonePresence);
            expect(doc.isLeft).toBe(true);
        });

        it("should NOT leave when leaveWhenAlone is false", () => {
            const { socket, doc } = createSetup({ leaveWhenAlone: false });
            initDocument(socket, { name: "test", count: 0 });

            const alonePresence = [{ user: { _hid: "me" }, lastSeen: new Date() }];

            for (let i = 0; i < SharedDocument._waitAloneUpdateCalls + 10; i++) {
                socket.trigger("presence-update", alonePresence);
            }

            expect(doc.isLeft).toBe(false);
        });
    });


    // ────────────────────────────────────────────────────────────────
    // 8. Mutation Safety
    // ────────────────────────────────────────────────────────────────
    describe("Mutation Safety", () => {

        it("document getter should return a clone", () => {
            const { socket, doc } = createSetup();
            initDocument(socket, { name: "test", count: 0 });

            const retrieved = doc.document;
            retrieved.name = "mutated";

            expect(doc.document.name).toBe("test");
        });

        it("document-init should not be affected by external mutation of original", () => {
            const { socket, doc } = createSetup();
            const original = { name: "test", count: 0 };
            initDocument(socket, original);

            // Server event passes an object - if someone mutates it later,
            // our internal state should not change
            const docCopy = doc.document;
            expect(docCopy).toEqual({ name: "test", count: 0 });
        });
    });


    // ────────────────────────────────────────────────────────────────
    // 9. Integrity Hashing
    // ────────────────────────────────────────────────────────────────
    describe("Integrity Hashing", () => {

        it("hash should be deterministic for same document", () => {
            const doc1 = { name: "test", count: 5 };
            const doc2 = { name: "test", count: 5 };
            expect(hashDocument(doc1)).toBe(hashDocument(doc2));
        });

        it("hash should be stable regardless of key order", () => {
            const doc1 = { name: "test", count: 5 };
            const doc2 = { count: 5, name: "test" };
            expect(hashDocument(doc1)).toBe(hashDocument(doc2));
        });

        it("patch should only apply when hash matches", () => {
            const { socket, doc } = createSetup();
            const initial = { name: "test", count: 0 };
            initDocument(socket, initial);

            const updated = { name: "patched", count: 0 };
            const correctHash = hashDocument(updated);

            socket.trigger("document-patch", {
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/name", value: "patched" }],
                integrityCheck: correctHash,
            });

            expect(doc.document.name).toBe("patched");
            expect(doc.version).toBe(1);
        });
    });


    // ────────────────────────────────────────────────────────────────
    // 10. Regression Tests (Fixed Bugs)
    // ────────────────────────────────────────────────────────────────
    describe("Regression Tests", () => {

        it("FIXED: onLeave callbacks should fire during leave", () => {
            // Bug: onLeave callbacks were registered but never called
            const { socket, doc } = createSetup();
            const leaveCb = jest.fn();
            doc.onLeave(leaveCb);

            initDocument(socket, { name: "test", count: 0 });
            doc.leave();

            expect(leaveCb).toHaveBeenCalledTimes(1);
            expect(leaveCb).toHaveBeenCalledWith({ name: "test", count: 0 });
        });

        it("FIXED: socket listeners should be cleaned up on leave", () => {
            // Bug: socket event listeners remained after leave, could cause
            // callbacks on a disconnected/left document
            const { socket, doc } = createSetup();
            const onChange = jest.fn();
            doc.onChange(onChange);
            initDocument(socket, { name: "test", count: 0 });
            onChange.mockClear();

            doc.leave();

            // After leave, socket handlers should be removed
            expect(socket.listenerCount("document-init")).toBe(0);
            expect(socket.listenerCount("document-patch")).toBe(0);

            // Events should not trigger onChange
            socket.trigger("document-init", { version: 99, document: { name: "ghost", count: 0 } });
            expect(onChange).toHaveBeenCalledTimes(0);
        });

        it("FIXED: aloneUpdateCalls should reset when other users join", () => {
            // Bug: _aloneUpdateCalls never reset, causing premature leave after
            // enough total alone cycles even if interrupted by other users
            const { socket, doc } = createSetup({ leaveWhenAlone: true });
            initDocument(socket, { name: "test", count: 0 });

            const alonePresence = [{ user: { _hid: "me" }, lastSeen: new Date() }];
            const multiPresence = [
                { user: { _hid: "me" }, lastSeen: new Date() },
                { user: { _hid: "other" }, lastSeen: new Date() },
            ];

            // 4 alone updates (threshold is 5)
            for (let i = 0; i < 4; i++) {
                socket.trigger("presence-update", alonePresence);
            }

            // Other user joins → counter MUST reset
            socket.trigger("presence-update", multiPresence);

            // Another 4 alone updates → should NOT trigger leave (counter was reset)
            for (let i = 0; i < 4; i++) {
                socket.trigger("presence-update", alonePresence);
            }

            expect(doc.isLeft).toBe(false);
        });

        it("FIXED: malformed patch should not crash but request sync", () => {
            // Bug: applyPatch threw without try/catch, crashing the handler
            const { socket, doc } = createSetup();
            initDocument(socket, { name: "test", count: 0 });
            socket.clearEmitted();

            // This operation will fail inside applyPatch
            expect(() => {
                socket.trigger("document-patch", {
                    fromVersion: 0,
                    toVersion: 1,
                    operations: [{ op: "move", from: "/nonexistent", path: "/name" }],
                    integrityCheck: "irrelevant",
                });
            }).not.toThrow();

            // Should have requested sync instead of crashing
            const syncRequests = socket.getEmitted("sync-1");
            expect(syncRequests.length).toBe(1);
        });

        it("FIXED: update should clone document to prevent external mutation", () => {
            // Bug: this._document = document stored a reference, allowing
            // external code to mutate the internal state
            const { socket, doc } = createSetup();
            initDocument(socket, { name: "test", count: 0 });

            const externalDoc = { name: "updated", count: 5 };
            doc.update(externalDoc);

            externalDoc.name = "mutated-externally";
            expect(doc.document.name).toBe("updated");
        });
    });


    // ────────────────────────────────────────────────────────────────
    // 11. Implemented Features
    // ────────────────────────────────────────────────────────────────
    describe("Implemented Features", () => {

        it("offChange should remove specific callback", () => {
            const { socket, doc } = createSetup();
            const cb1 = jest.fn();
            const cb2 = jest.fn();
            doc.onChange(cb1);
            doc.onChange(cb2);

            doc.offChange(cb1);

            initDocument(socket, { name: "test", count: 0 });

            expect(cb1).toHaveBeenCalledTimes(0);
            expect(cb2).toHaveBeenCalledTimes(1);
        });

        it("offLeave should remove specific callback", () => {
            const { socket, doc } = createSetup();
            const cb1 = jest.fn();
            const cb2 = jest.fn();
            doc.onLeave(cb1);
            doc.onLeave(cb2);

            doc.offLeave(cb1);

            initDocument(socket, { name: "test", count: 0 });
            doc.leave();

            expect(cb1).toHaveBeenCalledTimes(0);
            expect(cb2).toHaveBeenCalledTimes(1);
        });

        it("offPresenceChange should remove specific callback", () => {
            const { socket, doc } = createSetup();
            const cb1 = jest.fn();
            const cb2 = jest.fn();
            doc.onPresenceChange(cb1);
            doc.onPresenceChange(cb2);

            doc.offPresenceChange(cb1);

            socket.trigger("presence-update", []);

            expect(cb1).toHaveBeenCalledTimes(0);
            expect(cb2).toHaveBeenCalledTimes(1);
        });

        it("document getter should exist and return current state", () => {
            const { socket, doc } = createSetup();
            initDocument(socket, { name: "test", count: 42 });

            expect(doc.document).toEqual({ name: "test", count: 42 });
        });

        it("version getter should exist and return current version", () => {
            const { socket, doc } = createSetup();
            initDocument(socket, { name: "test", count: 0 }, 7);

            expect(doc.version).toBe(7);
        });

        it("presence getter should exist", () => {
            const { socket, doc } = createSetup();
            expect(doc.presence).toEqual([]);

            const presence = [{ user: { _hid: "1" }, lastSeen: new Date() }];
            socket.trigger("presence-update", presence);
            expect(doc.presence).toEqual(presence);
        });

        it("isLeft getter should exist", () => {
            const { socket, doc } = createSetup();
            expect(doc.isLeft).toBe(false);
            doc.leave();
            expect(doc.isLeft).toBe(true);
        });

        it("leave should be idempotent - calling twice should not error", () => {
            const { socket, doc } = createSetup();
            const leaveCb = jest.fn();
            doc.onLeave(leaveCb);
            initDocument(socket, { name: "test", count: 0 });

            doc.leave();
            doc.leave();
            doc.leave();

            expect(leaveCb).toHaveBeenCalledTimes(1);
            expect(doc.isLeft).toBe(true);
        });
    });


    // ────────────────────────────────────────────────────────────────
    // 12. Optimistic Update + Server Response
    // ────────────────────────────────────────────────────────────────
    describe("Optimistic Update + Server Response", () => {

        it("client update followed by server echo should not double-apply", () => {
            const { socket, doc } = createSetup();
            const onChange = jest.fn();
            const initial = { name: "test", count: 0 };
            initDocument(socket, initial);
            doc.onChange(onChange);

            // Client updates optimistically
            doc.update({ name: "clientUpdate", count: 0 });
            expect(doc.version).toBe(1);
            expect(doc.document.name).toBe("clientUpdate");

            // Server echoes the patch back
            // fromVersion=0 but client is at 1 → version mismatch
            // Check "already applied": toVersion(1) === clientVersion(1) → true
            const serverDoc = { name: "clientUpdate", count: 0 };
            socket.trigger("document-patch", {
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/name", value: "clientUpdate" }],
                integrityCheck: hashDocument(serverDoc),
            });

            // Should silently accept (already applied)
            expect(onChange).toHaveBeenCalledTimes(0);
            expect(doc.version).toBe(1);
        });

        it("client update followed by different server version should correct via pre-optimistic fallback", () => {
            const { socket, doc } = createSetup();
            const onChange = jest.fn();
            const initial = { name: "test", count: 0 };
            initDocument(socket, initial);
            doc.onChange(onChange);
            socket.clearEmitted();

            // Client updates optimistically
            doc.update({ name: "clientUpdate", count: 0 });

            // Server sends back DIFFERENT operations (schema validation modified it)
            const serverDoc = { name: "server-modified", count: 0 };
            socket.trigger("document-patch", {
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/name", value: "server-modified" }],
                integrityCheck: hashDocument(serverDoc),
            });

            // Should NOT request sync — pre-optimistic fallback resolves it
            const syncRequests = socket.getEmitted("sync-1");
            expect(syncRequests.length).toBe(0);
            // Document should be corrected to server's authoritative version
            expect(doc.document).toEqual(serverDoc);
            // onChange should fire exactly once (for the correction)
            expect(onChange).toHaveBeenCalledTimes(1);
        });

        it("echo with server-added fields should correct document without sync", () => {
            const { socket, doc } = createSetup();
            const initial = { name: "test", count: 0 };
            initDocument(socket, initial);
            socket.clearEmitted();

            // Client updates name
            doc.update({ name: "updated", count: 0 });

            // Server's schema added a default field during validation
            const serverDoc = { name: "updated", count: 0, extra: "default" };
            socket.trigger("document-patch", {
                fromVersion: 0,
                toVersion: 1,
                operations: [
                    { op: "replace", path: "/name", value: "updated" },
                    { op: "add", path: "/extra", value: "default" },
                ],
                integrityCheck: hashDocument(serverDoc),
            });

            expect(socket.getEmitted("sync-1").length).toBe(0);
            expect(doc.document).toEqual(serverDoc);
        });

        it("subsequent patches after echo correction should apply normally", () => {
            const { socket, doc } = createSetup();
            const initial = { name: "test", count: 0 };
            initDocument(socket, initial);

            // Client updates optimistically
            doc.update({ name: "clientVersion", count: 0 });

            // Server echo with modified operations
            const serverDocV1 = { name: "server-modified", count: 0 };
            socket.trigger("document-patch", {
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/name", value: "server-modified" }],
                integrityCheck: hashDocument(serverDocV1),
            });
            socket.clearEmitted();

            // Another client sends a patch at version 1 → should apply normally
            const serverDocV2 = { name: "server-modified", count: 42 };
            sendPatch(socket, 1, 2, serverDocV1, serverDocV2);

            expect(socket.getEmitted("sync-1").length).toBe(0);
            expect(doc.document).toEqual(serverDocV2);
        });

        it("multiple rapid updates should each emit a patch", () => {
            const { socket, doc } = createSetup();
            initDocument(socket, { name: "a", count: 0 });
            socket.clearEmitted();

            doc.update({ name: "b", count: 0 });
            doc.update({ name: "c", count: 0 });
            doc.update({ name: "d", count: 0 });

            const patches = socket.getEmitted("document-patch");
            expect(patches.length).toBe(3);
            expect(patches[0].args[0].fromVersion).toBe(0);
            expect(patches[1].args[0].fromVersion).toBe(1);
            expect(patches[2].args[0].fromVersion).toBe(2);
        });
    });


    // ────────────────────────────────────────────────────────────────
    // 13. Presence Ping Option (Bug Prevention)
    // ────────────────────────────────────────────────────────────────
    describe("Presence Ping Option (Bug Prevention)", () => {

        it("FIXED: service with presence:false should still send pings by default", () => {
            // Bug: A service connecting with { presence: false, leaveWhenAlone: false }
            // would never send presence-ping, causing the server to remove the user
            // after the presence cooldown (10s). presencePing now defaults to true.
            jest.useFakeTimers();
            const { socket } = createSetup({ presence: false, leaveWhenAlone: false });

            jest.advanceTimersByTime(10000);
            const pings = socket.getEmitted("presence-ping");
            expect(pings.length).toBe(2); // 5s + 10s

            jest.useRealTimers();
        });

        it("presencePing:true should emit pings regardless of presence option", () => {
            jest.useFakeTimers();
            const { socket } = createSetup({ presence: false, presencePing: true });

            jest.advanceTimersByTime(15000);
            const pings = socket.getEmitted("presence-ping");
            expect(pings.length).toBe(3);

            jest.useRealTimers();
        });

        it("presencePing:false should stop pings even when presence is true", () => {
            jest.useFakeTimers();
            const { socket } = createSetup({ presence: true, presencePing: false });

            jest.advanceTimersByTime(15000);
            const pings = socket.getEmitted("presence-ping");
            expect(pings.length).toBe(0);

            jest.useRealTimers();
        });

        it("leave should clear presencePing interval", () => {
            jest.useFakeTimers();
            const { socket, doc } = createSetup({ presencePing: true });

            jest.advanceTimersByTime(5000);
            expect(socket.getEmitted("presence-ping").length).toBe(1);

            doc.leave();
            socket.clearEmitted();

            jest.advanceTimersByTime(15000);
            expect(socket.getEmitted("presence-ping").length).toBe(0);

            jest.useRealTimers();
        });

        it("default options should include presencePing:true", () => {
            jest.useFakeTimers();
            const { socket } = createSetup(); // No options = all defaults

            jest.advanceTimersByTime(5000);
            expect(socket.getEmitted("presence-ping").length).toBe(1);

            jest.useRealTimers();
        });
    });


    // ────────────────────────────────────────────────────────────────
    // 14. Stress / Edge Cases
    // ────────────────────────────────────────────────────────────────
    describe("Stress / Edge Cases", () => {

        it("100 sequential patches should maintain correct version", () => {
            const { socket, doc } = createSetup();
            let current: TestDoc = { name: "start", count: 0 };
            initDocument(socket, current);

            for (let i = 0; i < 100; i++) {
                const next = { name: `v${i + 1}`, count: i + 1 };
                sendPatch(socket, i, i + 1, current, next);
                current = next;
            }

            expect(doc.version).toBe(100);
            expect(doc.document).toEqual({ name: "v100", count: 100 });
        });

        it("alternating document-init and patches should maintain consistency", () => {
            const { socket, doc } = createSetup();
            const onChange = jest.fn();
            doc.onChange(onChange);

            // Init
            initDocument(socket, { name: "a", count: 0 });
            // Patch
            sendPatch(socket, 0, 1, { name: "a", count: 0 }, { name: "b", count: 0 });
            // Re-init (full sync from server)
            socket.trigger("sync-2", { version: 5, document: { name: "c", count: 10 } });
            // Patch after re-init
            sendPatch(socket, 5, 6, { name: "c", count: 10 }, { name: "d", count: 10 });

            expect(doc.version).toBe(6);
            expect(doc.document).toEqual({ name: "d", count: 10 });
            expect(onChange).toHaveBeenCalledTimes(4);
        });

        it("empty presence array should still notify listeners", () => {
            const { socket, doc } = createSetup();
            const callback = jest.fn();
            doc.onPresenceChange(callback);

            socket.trigger("presence-update", []);

            expect(callback).toHaveBeenCalledTimes(1);
            expect(callback).toHaveBeenCalledWith([]);
        });
    });


    // ────────────────────────────────────────────────────────────────
    // 15. Two patches in flight (derived field / fast typing)
    // ────────────────────────────────────────────────────────────────
    describe("Two patches in flight", () => {

        const emittedPatches = (socket: MockSocket) =>
            socket.getEmitted("document-patch").map(e => e.args[0]);

        it("echo of the first patch does NOT force a resync and the second survives (id path)", () => {
            const { socket, doc } = createSetup();
            initDocument(socket, { name: "", count: 0 });
            socket.clearEmitted();

            // Two optimistic writes before any echo (label + derived field).
            doc.update({ name: "d", count: 0 });
            doc.update({ name: "d", count: 1 });

            expect(doc.version).toBe(2);
            expect(doc.document).toEqual({ name: "d", count: 1 });

            const [p1, p2] = emittedPatches(socket);
            expect(p1.fromVersion).toBe(0);
            expect(p2.fromVersion).toBe(1);
            expect(typeof p1.id).toBe("string");
            socket.clearEmitted();

            // Echo of P1 (0->1): the old handler was at version 2 here and emitted
            // a spurious sync-1, which a stale sync-2 could answer by dropping P2.
            socket.trigger("document-patch", {
                id: p1.id, fromVersion: 0, toVersion: 1,
                operations: [{ op: "replace", path: "/name", value: "d" }],
                integrityCheck: hashDocument({ name: "d", count: 0 }),
            });
            expect(socket.getEmitted("sync-1").length).toBe(0);
            expect(doc.document).toEqual({ name: "d", count: 1 });

            // Echo of P2 (1->2).
            socket.trigger("document-patch", {
                id: p2.id, fromVersion: 1, toVersion: 2,
                operations: [{ op: "replace", path: "/count", value: 1 }],
                integrityCheck: hashDocument({ name: "d", count: 1 }),
            });
            expect(socket.getEmitted("sync-1").length).toBe(0);
            expect(doc.document).toEqual({ name: "d", count: 1 });
            expect(doc.version).toBe(2);
        });

        it("falls back to the version/FIFO floor when the server does not mirror the id", () => {
            const { socket, doc } = createSetup();
            initDocument(socket, { name: "", count: 0 });
            doc.update({ name: "d", count: 0 });
            doc.update({ name: "d", count: 1 });
            socket.clearEmitted();

            socket.trigger("document-patch", {
                fromVersion: 0, toVersion: 1,
                operations: [{ op: "replace", path: "/name", value: "d" }],
                integrityCheck: hashDocument({ name: "d", count: 0 }),
            });
            socket.trigger("document-patch", {
                fromVersion: 1, toVersion: 2,
                operations: [{ op: "replace", path: "/count", value: 1 }],
                integrityCheck: hashDocument({ name: "d", count: 1 }),
            });

            expect(socket.getEmitted("sync-1").length).toBe(0);
            expect(doc.document).toEqual({ name: "d", count: 1 });
            expect(doc.version).toBe(2);
        });

        it("adopts the server's normalized ops on the first echo and keeps the second edit", () => {
            const { socket, doc } = createSetup();
            initDocument(socket, { name: "", count: 0 });
            doc.update({ name: "d", count: 0 });
            doc.update({ name: "d", count: 1 });
            const [p1, p2] = emittedPatches(socket);
            socket.clearEmitted();

            // Server normalised the first patch — the echo carries the server's
            // own ops, not the client's.
            socket.trigger("document-patch", {
                id: p1.id, fromVersion: 0, toVersion: 1,
                operations: [{ op: "replace", path: "/name", value: "D" }],
                integrityCheck: hashDocument({ name: "D", count: 0 }),
            });
            expect(socket.getEmitted("sync-1").length).toBe(0);
            expect(doc.document).toEqual({ name: "D", count: 1 });

            socket.trigger("document-patch", {
                id: p2.id, fromVersion: 1, toVersion: 2,
                operations: [{ op: "replace", path: "/count", value: 1 }],
                integrityCheck: hashDocument({ name: "D", count: 1 }),
            });
            expect(socket.getEmitted("sync-1").length).toBe(0);
            expect(doc.document).toEqual({ name: "D", count: 1 });
        });
    });
});
