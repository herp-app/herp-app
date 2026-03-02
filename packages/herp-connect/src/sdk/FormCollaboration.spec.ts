const { jest } = import.meta;
import FormCollaboration from "./FormCollaboration.js";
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

interface TestFields {
    title: string;
    count: number;
    active: boolean;
}

interface CollaborationDocument {
    _hid: string;
    renderedFields: Record<string, any>;
    collaborators: any[];
    initialContent: Record<string, any>;
}

function createSetup() {
    const socket = new MockSocket();
    const connector = {
        websocket: { connect: () => socket },
    } as any;
    const collab = new FormCollaboration<TestFields>("test-collab-123", connector);
    return { socket, collab };
}

function makeRenderedFields(fields: Record<string, { value: any; excluded?: boolean }>): Record<string, any> {
    const result: Record<string, any> = {};
    for (const [name, data] of Object.entries(fields)) {
        result[name] = {
            _hid: `Field__string.${name}`,
            changed: false,
            edits: [],
            errorShow: false,
            excluded: data.excluded ?? false,
            focus: [],
            path: [name],
            schemaPath: [name],
            touched: false,
            value: data.value,
        };
    }
    return result;
}

function makeDocument(renderedFields: Record<string, any>): CollaborationDocument {
    return {
        _hid: "FormCollaborationData.test123",
        renderedFields,
        collaborators: [],
        initialContent: {},
    };
}

function initCollab(socket: MockSocket, doc: CollaborationDocument, version = 0) {
    socket.trigger("document-init", { version, document: doc });
}


// ─── Tests ──────────────────────────────────────────────────────────

describe("FormCollaboration", () => {

    // ────────────────────────────────────────────────────────────────
    // 1. getDocument
    // ────────────────────────────────────────────────────────────────
    describe("getDocument", () => {

        it("should extract plain values from renderedFields", () => {
            const { socket, collab } = createSetup();
            const fields = makeRenderedFields({
                title: { value: "Hello World" },
                count: { value: 42 },
                active: { value: true },
            });

            initCollab(socket, makeDocument(fields));

            const doc = collab.getDocument();
            expect(doc).toEqual({ title: "Hello World", count: 42, active: true });
        });

        it("should exclude fields marked as excluded", () => {
            const { socket, collab } = createSetup();
            const fields = makeRenderedFields({
                title: { value: "Visible" },
                secret: { value: "Hidden", excluded: true },
            });

            initCollab(socket, makeDocument(fields));

            const doc = collab.getDocument();
            expect(doc).toEqual({ title: "Visible" });
            expect(doc).not.toHaveProperty("secret");
        });

        it("should include falsy values (0, false, empty string)", () => {
            const { socket, collab } = createSetup();
            const fields = makeRenderedFields({
                title: { value: "" },
                count: { value: 0 },
                active: { value: false },
            });

            initCollab(socket, makeDocument(fields));

            const doc = collab.getDocument();
            expect(doc).toEqual({ title: "", count: 0, active: false });
        });

        it("should include null values", () => {
            const { socket, collab } = createSetup();
            const fields = makeRenderedFields({
                title: { value: null },
            });

            initCollab(socket, makeDocument(fields));

            const doc = collab.getDocument();
            expect(doc).toEqual({ title: null });
        });

        it("should return empty object when no renderedFields exist", () => {
            const { socket, collab } = createSetup();
            initCollab(socket, { _hid: "test", renderedFields: {}, collaborators: [], initialContent: {} });

            expect(collab.getDocument()).toEqual({});
        });

        it("should return empty object before document-init", () => {
            const { collab } = createSetup();
            expect(collab.getDocument()).toEqual({});
        });

        it("should not include fields without value property", () => {
            const { socket, collab } = createSetup();
            const fields: Record<string, any> = {
                title: {
                    _hid: "Field__string.title",
                    changed: false,
                    edits: [],
                    excluded: false,
                    // no "value" property
                },
                count: {
                    _hid: "Field__string.count",
                    changed: false,
                    edits: [],
                    excluded: false,
                    value: 5,
                },
            };

            initCollab(socket, makeDocument(fields));

            const doc = collab.getDocument();
            expect(doc).toEqual({ count: 5 });
            expect(doc).not.toHaveProperty("title");
        });
    });


    // ────────────────────────────────────────────────────────────────
    // 2. alterDocument
    // ────────────────────────────────────────────────────────────────
    describe("alterDocument", () => {

        it("should emit set-values after debounce", () => {
            jest.useFakeTimers();
            const { socket, collab } = createSetup();
            const fields = makeRenderedFields({ title: { value: "test" } });
            initCollab(socket, makeDocument(fields));
            socket.clearEmitted();

            collab.alterDocument({ title: "updated" } as any);

            // Should not emit immediately
            expect(socket.getEmitted("set-values").length).toBe(0);

            // After debounce
            jest.advanceTimersByTime(200);

            const emitted = socket.getEmitted("set-values");
            expect(emitted.length).toBe(1);
            expect(emitted[0].args[0]).toEqual({ title: "updated" });

            jest.useRealTimers();
        });

        it("should debounce rapid calls", () => {
            jest.useFakeTimers();
            const { socket, collab } = createSetup();
            const fields = makeRenderedFields({ title: { value: "test" } });
            initCollab(socket, makeDocument(fields));
            socket.clearEmitted();

            collab.alterDocument({ title: "a" } as any);
            jest.advanceTimersByTime(100);
            collab.alterDocument({ title: "b" } as any);
            jest.advanceTimersByTime(100);
            collab.alterDocument({ title: "c" } as any);
            jest.advanceTimersByTime(200);

            const emitted = socket.getEmitted("set-values");
            expect(emitted.length).toBe(1);
            expect(emitted[0].args[0]).toEqual({ title: "c" });

            jest.useRealTimers();
        });

        it("should not emit when no renderedFields exist", () => {
            jest.useFakeTimers();
            const { socket, collab } = createSetup();
            // No document-init → no renderedFields
            socket.clearEmitted();

            collab.alterDocument({ title: "test" } as any);
            jest.advanceTimersByTime(500);

            expect(socket.getEmitted("set-values").length).toBe(0);

            jest.useRealTimers();
        });
    });


    // ────────────────────────────────────────────────────────────────
    // 3. Collaboration Lifecycle
    // ────────────────────────────────────────────────────────────────
    describe("Collaboration Lifecycle", () => {

        it("should connect to correct namespace", () => {
            const socket = new MockSocket();
            let connectedNamespace = "";
            const connector = {
                websocket: {
                    connect: (ns: string) => {
                        connectedNamespace = ns;
                        return socket;
                    }
                },
            } as any;

            new FormCollaboration("my-collab-id", connector);
            expect(connectedNamespace).toBe("/formCollaboration/my-collab-id");
        });

        it("should have presence enabled by default", () => {
            const { socket } = createSetup();

            // Presence-update listener should be registered
            expect(socket.listenerCount("presence-update")).toBe(1);
        });

        it("should fire onChange when document changes from server patch", () => {
            const { socket, collab } = createSetup();
            const onChange = jest.fn();

            const v0Fields = makeRenderedFields({ title: { value: "test" } });
            const v0Doc = makeDocument(v0Fields);
            initCollab(socket, v0Doc);
            collab.onChange(onChange);
            onChange.mockClear();

            // Server sends patch
            const v1Fields = makeRenderedFields({ title: { value: "updated" } });
            const v1Doc = makeDocument(v1Fields);

            socket.trigger("document-patch", {
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/renderedFields/title/value", value: "updated" }],
                integrityCheck: hashDocument(v1Doc),
            });

            expect(onChange).toHaveBeenCalledTimes(1);
        });

        it("should fire onChange exactly once per patch", () => {
            const { socket, collab } = createSetup();
            const onChange = jest.fn();

            const v0Fields = makeRenderedFields({ title: { value: "v0" } });
            initCollab(socket, makeDocument(v0Fields));
            collab.onChange(onChange);
            onChange.mockClear();

            // Send 3 sequential patches
            const v1Fields = makeRenderedFields({ title: { value: "v1" } });
            const v1Doc = makeDocument(v1Fields);
            socket.trigger("document-patch", {
                fromVersion: 0, toVersion: 1,
                operations: [{ op: "replace", path: "/renderedFields/title/value", value: "v1" }],
                integrityCheck: hashDocument(v1Doc),
            });

            const v2Fields = makeRenderedFields({ title: { value: "v2" } });
            const v2Doc = makeDocument(v2Fields);
            socket.trigger("document-patch", {
                fromVersion: 1, toVersion: 2,
                operations: [{ op: "replace", path: "/renderedFields/title/value", value: "v2" }],
                integrityCheck: hashDocument(v2Doc),
            });

            const v3Fields = makeRenderedFields({ title: { value: "v3" } });
            const v3Doc = makeDocument(v3Fields);
            socket.trigger("document-patch", {
                fromVersion: 2, toVersion: 3,
                operations: [{ op: "replace", path: "/renderedFields/title/value", value: "v3" }],
                integrityCheck: hashDocument(v3Doc),
            });

            // Exactly 3 calls — one per patch, no duplicates
            expect(onChange).toHaveBeenCalledTimes(3);
        });

        it("should not fire onChange for own optimistic echo with matching hash", () => {
            const { socket, collab } = createSetup();
            const onChange = jest.fn();

            const v0Fields = makeRenderedFields({ title: { value: "test" } });
            const v0Doc = makeDocument(v0Fields);
            initCollab(socket, v0Doc);
            collab.onChange(onChange);
            onChange.mockClear();

            // Client updates
            const v1Fields = makeRenderedFields({ title: { value: "updated" } });
            const v1Doc = makeDocument(v1Fields);
            collab.update(v1Doc);

            // Server echoes back with matching hash
            socket.trigger("document-patch", {
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/renderedFields/title/value", value: "updated" }],
                integrityCheck: hashDocument(v1Doc),
            });

            // onChange should NOT fire for the echo (already applied optimistically)
            expect(onChange).toHaveBeenCalledTimes(0);
        });

        it("should fire onChange exactly once for echo with pre-optimistic fallback", () => {
            const { socket, collab } = createSetup();
            const onChange = jest.fn();

            const v0Fields = makeRenderedFields({ title: { value: "test" } });
            const v0Doc = makeDocument(v0Fields);
            initCollab(socket, v0Doc);
            collab.onChange(onChange);
            onChange.mockClear();

            // Client updates
            const clientFields = makeRenderedFields({ title: { value: "client-version" } });
            const clientDoc = makeDocument(clientFields);
            collab.update(clientDoc);

            // Server echo with different operations (schema validation modified it)
            const serverFields = makeRenderedFields({ title: { value: "server-version" } });
            const serverDoc = makeDocument(serverFields);
            socket.trigger("document-patch", {
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/renderedFields/title/value", value: "server-version" }],
                integrityCheck: hashDocument(serverDoc),
            });

            // onChange fires exactly once for the correction
            expect(onChange).toHaveBeenCalledTimes(1);
            // No sync-1 sent
            expect(socket.getEmitted("sync-1").length).toBe(0);
        });

        it("should clean up on leave", () => {
            const { socket, collab } = createSetup();
            const fields = makeRenderedFields({ title: { value: "test" } });
            initCollab(socket, makeDocument(fields));

            collab.leave();

            expect(collab.isLeft).toBe(true);
            expect(socket.connected).toBe(false);
            expect(socket.listenerCount("document-init")).toBe(0);
            expect(socket.listenerCount("document-patch")).toBe(0);
            expect(socket.listenerCount("sync-2")).toBe(0);
            expect(socket.listenerCount("presence-update")).toBe(0);
        });
    });


    // ────────────────────────────────────────────────────────────────
    // 4. Presence
    // ────────────────────────────────────────────────────────────────
    describe("Presence", () => {

        it("should update presence on presence-update event", () => {
            const { socket, collab } = createSetup();
            const onPresence = jest.fn();
            collab.onPresenceChange(onPresence);

            const presenceData = [
                { user: { _hid: "User.1", realName: "Alice" }, lastSeen: new Date() },
                { user: { _hid: "User.2", realName: "Bob" }, lastSeen: new Date() },
            ];

            socket.trigger("presence-update", presenceData);

            expect(onPresence).toHaveBeenCalledTimes(1);
            expect(collab.presence).toEqual(presenceData);
        });

        it("should fire onPresenceChange exactly once per update", () => {
            const { socket, collab } = createSetup();
            const onPresence = jest.fn();
            collab.onPresenceChange(onPresence);

            for (let i = 0; i < 5; i++) {
                socket.trigger("presence-update", [
                    { user: { _hid: `User.${i}`, realName: `User ${i}` }, lastSeen: new Date() },
                ]);
            }

            expect(onPresence).toHaveBeenCalledTimes(5);
        });
    });


    // ────────────────────────────────────────────────────────────────
    // 5. Edge Cases
    // ────────────────────────────────────────────────────────────────
    describe("Edge Cases", () => {

        it("getDocument should handle nested field paths", () => {
            const { socket, collab } = createSetup();
            const fields: Record<string, any> = {
                "address.street": {
                    _hid: "Field.street",
                    excluded: false,
                    value: "Main St",
                },
                "address.city": {
                    _hid: "Field.city",
                    excluded: false,
                    value: "Berlin",
                },
            };

            initCollab(socket, makeDocument(fields));

            const doc = collab.getDocument() as any;
            expect(doc.address).toBeDefined();
            expect(doc.address.street).toBe("Main St");
            expect(doc.address.city).toBe("Berlin");
        });

        it("alterDocument after leave should not emit", () => {
            jest.useFakeTimers();
            const { socket, collab } = createSetup();
            const fields = makeRenderedFields({ title: { value: "test" } });
            initCollab(socket, makeDocument(fields));

            collab.leave();
            socket.clearEmitted();

            collab.alterDocument({ title: "should-not-emit" } as any);
            jest.advanceTimersByTime(500);

            expect(socket.getEmitted("set-values").length).toBe(0);

            jest.useRealTimers();
        });

        it("update after leave should not emit", () => {
            const { socket, collab } = createSetup();
            const fields = makeRenderedFields({ title: { value: "test" } });
            const doc = makeDocument(fields);
            initCollab(socket, doc);

            collab.leave();
            socket.clearEmitted();

            const updatedFields = makeRenderedFields({ title: { value: "updated" } });
            collab.update(makeDocument(updatedFields));

            expect(socket.getEmitted("document-patch").length).toBe(0);
        });

        it("getDocument should work correctly after receiving patches", () => {
            const { socket, collab } = createSetup();
            const v0Fields = makeRenderedFields({ title: { value: "v0" }, count: { value: 10 } });
            const v0Doc = makeDocument(v0Fields);
            initCollab(socket, v0Doc);

            // Receive a patch that changes the title value
            const v1Fields = makeRenderedFields({ title: { value: "v1" }, count: { value: 10 } });
            const v1Doc = makeDocument(v1Fields);
            socket.trigger("document-patch", {
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/renderedFields/title/value", value: "v1" }],
                integrityCheck: hashDocument(v1Doc),
            });

            const doc = collab.getDocument();
            expect(doc).toEqual({ title: "v1", count: 10 });
        });
    });
});
