import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";
import { renderHook, act } from "@testing-library/react";
import SHA256 from "crypto-js/sha256";
import encHex from "crypto-js/enc-hex";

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
    return SHA256(stableStringify(doc)).toString(encHex);
}

// ─── Mock Socket ────────────────────────────────────────────────────

class MockSocket {
    private _listeners: Map<string, Set<Function>> = new Map();

    on(event: string, callback: Function) {
        if (!this._listeners.has(event)) this._listeners.set(event, new Set());
        this._listeners.get(event)!.add(callback);
    }

    off(event: string, callback: Function) {
        this._listeners.get(event)?.delete(callback);
    }

    // Test helper: simulate server event
    trigger(event: string, ...args: any[]) {
        for (const cb of this._listeners.get(event) || []) {
            (cb as any)(...args);
        }
    }

    listenerCount(event: string): number {
        return this._listeners.get(event)?.size || 0;
    }
}

// ─── Mock useSocketConnection ───────────────────────────────────────

let mockSocket: MockSocket;
let mockEmit: Mock;

vi.mock("./socket/useSocketConnection", () => ({
    default: vi.fn(),
}));

import useSocketConnection from "./socket/useSocketConnection";
import { useSharedDocument } from "./useSharedDocument";

beforeEach(() => {
    mockSocket = new MockSocket();
    mockEmit = vi.fn();
    vi.mocked(useSocketConnection).mockReturnValue([mockSocket as any, mockEmit]);
});

// ─── Test Types ─────────────────────────────────────────────────────

interface TestDoc {
    name: string;
    count: number;
}

function sendPatch(fromVersion: number, toVersion: number, fromDoc: TestDoc, toDoc: TestDoc) {
    const operations = [];
    for (const key of Object.keys(toDoc)) {
        if ((toDoc as any)[key] !== (fromDoc as any)[key]) {
            operations.push({ op: "replace", path: `/${key}`, value: (toDoc as any)[key] });
        }
    }
    mockSocket.trigger("document-patch", {
        fromVersion,
        toVersion,
        operations,
        integrityCheck: hashDocument(toDoc),
    });
}

// ─── Tests ──────────────────────────────────────────────────────────

describe("useSharedDocument Battle Proof Tests", () => {

    // ────────────────────────────────────────────────────────────────
    // 1. Document Sync
    // ────────────────────────────────────────────────────────────────
    describe("Document Sync", () => {

        it("document-init should set document and version", () => {
            const { result } = renderHook(() =>
                useSharedDocument<TestDoc>({ namespace: "/test" })
            );

            act(() => {
                mockSocket.trigger("document-init", {
                    version: 3,
                    document: { name: "hello", count: 5 },
                });
            });

            expect(result.current.document).toEqual({ name: "hello", count: 5 });
        });

        it("sync-2 should set document and version", () => {
            const { result } = renderHook(() =>
                useSharedDocument<TestDoc>({ namespace: "/test" })
            );

            act(() => {
                mockSocket.trigger("sync-2", {
                    version: 7,
                    document: { name: "synced", count: 99 },
                });
            });

            expect(result.current.document).toEqual({ name: "synced", count: 99 });
        });

        it("sync-2 should overwrite previous state", () => {
            const { result } = renderHook(() =>
                useSharedDocument<TestDoc>({ namespace: "/test" })
            );

            act(() => {
                mockSocket.trigger("document-init", {
                    version: 0,
                    document: { name: "old", count: 1 },
                });
            });

            act(() => {
                mockSocket.trigger("sync-2", {
                    version: 5,
                    document: { name: "new", count: 10 },
                });
            });

            expect(result.current.document).toEqual({ name: "new", count: 10 });
        });
    });


    // ────────────────────────────────────────────────────────────────
    // 2. Patch Handling
    // ────────────────────────────────────────────────────────────────
    describe("Patch Handling", () => {

        it("valid patch with matching version and hash should apply", () => {
            const { result } = renderHook(() =>
                useSharedDocument<TestDoc>({ namespace: "/test" })
            );

            const initial = { name: "test", count: 0 };
            act(() => {
                mockSocket.trigger("document-init", { version: 0, document: initial });
            });

            const updated = { name: "patched", count: 0 };
            act(() => {
                sendPatch(0, 1, initial, updated);
            });

            expect(result.current.document).toEqual(updated);
        });

        it("sequential patches should apply correctly and track version", () => {
            const { result } = renderHook(() =>
                useSharedDocument<TestDoc>({ namespace: "/test" })
            );

            const v0 = { name: "a", count: 0 };
            act(() => {
                mockSocket.trigger("document-init", { version: 0, document: v0 });
            });

            const v1 = { name: "b", count: 0 };
            act(() => sendPatch(0, 1, v0, v1));

            const v2 = { name: "b", count: 5 };
            act(() => sendPatch(1, 2, v1, v2));

            const v3 = { name: "c", count: 10 };
            act(() => sendPatch(2, 3, v2, v3));

            expect(result.current.document).toEqual(v3);
        });

        it("patch with wrong version should request sync", () => {
            renderHook(() =>
                useSharedDocument<TestDoc>({ namespace: "/test" })
            );

            act(() => {
                mockSocket.trigger("document-init", {
                    version: 0,
                    document: { name: "test", count: 0 },
                });
            });
            mockEmit.mockClear();

            act(() => {
                mockSocket.trigger("document-patch", {
                    fromVersion: 5,
                    toVersion: 6,
                    operations: [{ op: "replace", path: "/name", value: "new" }],
                    integrityCheck: hashDocument({ name: "new", count: 0 }),
                });
            });

            expect(mockEmit).toHaveBeenCalledWith("sync-1", expect.any(String));
        });

        it("patch with wrong integrity hash should request sync", () => {
            renderHook(() =>
                useSharedDocument<TestDoc>({ namespace: "/test" })
            );

            act(() => {
                mockSocket.trigger("document-init", {
                    version: 0,
                    document: { name: "test", count: 0 },
                });
            });
            mockEmit.mockClear();

            act(() => {
                mockSocket.trigger("document-patch", {
                    fromVersion: 0,
                    toVersion: 1,
                    operations: [{ op: "replace", path: "/name", value: "patched" }],
                    integrityCheck: "wrong-hash",
                });
            });

            expect(mockEmit).toHaveBeenCalledWith("sync-1", expect.any(String));
        });

        it("malformed patch should not crash and should request sync", () => {
            renderHook(() =>
                useSharedDocument<TestDoc>({ namespace: "/test" })
            );

            act(() => {
                mockSocket.trigger("document-init", {
                    version: 0,
                    document: { name: "test", count: 0 },
                });
            });
            mockEmit.mockClear();

            expect(() => {
                act(() => {
                    mockSocket.trigger("document-patch", {
                        fromVersion: 0,
                        toVersion: 1,
                        operations: [{ op: "replace", path: "/nonexistent/deep/path", value: "x" }],
                        integrityCheck: "anything",
                    });
                });
            }).not.toThrow();

            expect(mockEmit).toHaveBeenCalledWith("sync-1", expect.any(String));
        });

        it("already-applied patch should be silently ignored", () => {
            const { result } = renderHook(() =>
                useSharedDocument<TestDoc>({ namespace: "/test" })
            );

            const initial = { name: "test", count: 0 };
            act(() => {
                mockSocket.trigger("document-init", { version: 0, document: initial });
            });

            // Apply patch normally
            const updated = { name: "patched", count: 0 };
            act(() => sendPatch(0, 1, initial, updated));
            mockEmit.mockClear();

            // Server echoes same patch (toVersion matches current, hash matches)
            act(() => {
                mockSocket.trigger("document-patch", {
                    fromVersion: 0,
                    toVersion: 1,
                    operations: [{ op: "replace", path: "/name", value: "patched" }],
                    integrityCheck: hashDocument(updated),
                });
            });

            // Should NOT request sync (patch already applied)
            expect(mockEmit).not.toHaveBeenCalledWith("sync-1", expect.any(String));
        });
    });


    // ────────────────────────────────────────────────────────────────
    // 3. Update Method
    // ────────────────────────────────────────────────────────────────
    describe("Update Method", () => {

        it("updateDocument should emit patch with correct operations", () => {
            const { result } = renderHook(() =>
                useSharedDocument<TestDoc>({ namespace: "/test" })
            );

            act(() => {
                mockSocket.trigger("document-init", {
                    version: 0,
                    document: { name: "test", count: 0 },
                });
            });
            mockEmit.mockClear();

            act(() => {
                result.current.updateDocument((doc) => {
                    doc.name = "updated";
                });
            });

            expect(mockEmit).toHaveBeenCalledWith(
                "document-patch",
                expect.objectContaining({
                    fromVersion: 0,
                    toVersion: 1,
                    operations: expect.arrayContaining([
                        expect.objectContaining({ op: "replace", path: "/name", value: "updated" }),
                    ]),
                })
            );
        });

        it("updateDocument should not emit for no-op changes", () => {
            const { result } = renderHook(() =>
                useSharedDocument<TestDoc>({ namespace: "/test" })
            );

            act(() => {
                mockSocket.trigger("document-init", {
                    version: 0,
                    document: { name: "test", count: 0 },
                });
            });
            mockEmit.mockClear();

            act(() => {
                result.current.updateDocument((doc) => {
                    // No changes
                });
            });

            expect(mockEmit).not.toHaveBeenCalledWith("document-patch", expect.anything());
        });

        it("updateDocument should update local document optimistically", () => {
            const { result } = renderHook(() =>
                useSharedDocument<TestDoc>({ namespace: "/test" })
            );

            act(() => {
                mockSocket.trigger("document-init", {
                    version: 0,
                    document: { name: "test", count: 0 },
                });
            });

            act(() => {
                result.current.updateDocument((doc) => {
                    doc.name = "optimistic";
                    doc.count = 42;
                });
            });

            expect(result.current.document).toEqual({ name: "optimistic", count: 42 });
        });

        it("updateDocument should not work before document-init", () => {
            const { result } = renderHook(() =>
                useSharedDocument<TestDoc>({ namespace: "/test" })
            );
            mockEmit.mockClear();

            act(() => {
                result.current.updateDocument((doc) => {
                    doc.name = "should-not-work";
                });
            });

            expect(mockEmit).not.toHaveBeenCalledWith("document-patch", expect.anything());
        });

        it("multiple rapid updates should each emit a patch", () => {
            const { result } = renderHook(() =>
                useSharedDocument<TestDoc>({ namespace: "/test" })
            );

            act(() => {
                mockSocket.trigger("document-init", {
                    version: 0,
                    document: { name: "a", count: 0 },
                });
            });
            mockEmit.mockClear();

            act(() => {
                result.current.updateDocument((doc) => { doc.name = "b"; });
            });
            act(() => {
                result.current.updateDocument((doc) => { doc.name = "c"; });
            });
            act(() => {
                result.current.updateDocument((doc) => { doc.name = "d"; });
            });

            const patchCalls = mockEmit.mock.calls.filter(
                (c: any) => c[0] === "document-patch"
            );
            expect(patchCalls.length).toBe(3);
            expect(patchCalls[0][1].fromVersion).toBe(0);
            expect(patchCalls[1][1].fromVersion).toBe(1);
            expect(patchCalls[2][1].fromVersion).toBe(2);
        });
    });


    // ────────────────────────────────────────────────────────────────
    // 4. Presence System
    // ────────────────────────────────────────────────────────────────
    describe("Presence System", () => {

        it("presence-update should update presence state", () => {
            const { result } = renderHook(() =>
                useSharedDocument<TestDoc>({ namespace: "/test", presence: true })
            );

            const presenceData = [
                { user: { _hid: "1", realName: "Alice" }, lastSeen: new Date() },
                { user: { _hid: "2", realName: "Bob" }, lastSeen: new Date() },
            ];

            act(() => {
                mockSocket.trigger("presence-update", presenceData);
            });

            expect(result.current.presence).toEqual(presenceData);
        });

        it("presence-update should NOT register when presence option is false", () => {
            renderHook(() =>
                useSharedDocument<TestDoc>({ namespace: "/test", presence: false })
            );

            expect(mockSocket.listenerCount("presence-update")).toBe(0);
        });

        it("presence-update should register when presence option is true", () => {
            renderHook(() =>
                useSharedDocument<TestDoc>({ namespace: "/test", presence: true })
            );

            expect(mockSocket.listenerCount("presence-update")).toBe(1);
        });
    });


    // ────────────────────────────────────────────────────────────────
    // 5. Cleanup on Unmount
    // ────────────────────────────────────────────────────────────────
    describe("Cleanup on Unmount", () => {

        it("should remove all socket listeners on unmount", () => {
            const { unmount } = renderHook(() =>
                useSharedDocument<TestDoc>({ namespace: "/test", presence: true })
            );

            expect(mockSocket.listenerCount("document-init")).toBe(1);
            expect(mockSocket.listenerCount("sync-2")).toBe(1);
            expect(mockSocket.listenerCount("document-patch")).toBe(1);
            expect(mockSocket.listenerCount("connect")).toBe(1);
            expect(mockSocket.listenerCount("presence-update")).toBe(1);

            unmount();

            expect(mockSocket.listenerCount("document-init")).toBe(0);
            expect(mockSocket.listenerCount("sync-2")).toBe(0);
            expect(mockSocket.listenerCount("document-patch")).toBe(0);
            expect(mockSocket.listenerCount("connect")).toBe(0);
            expect(mockSocket.listenerCount("presence-update")).toBe(0);
        });
    });


    // ────────────────────────────────────────────────────────────────
    // 6. Regression Tests
    // ────────────────────────────────────────────────────────────────
    describe("Regression Tests", () => {

        it("FIXED: incoming patch should increment version", () => {
            // Bug: patchVersionRef was not updated after applying incoming patches.
            // This caused every second server patch to trigger a full sync.
            const { result } = renderHook(() =>
                useSharedDocument<TestDoc>({ namespace: "/test" })
            );

            const v0 = { name: "a", count: 0 };
            act(() => {
                mockSocket.trigger("document-init", { version: 0, document: v0 });
            });

            // Apply first patch
            const v1 = { name: "b", count: 0 };
            act(() => sendPatch(0, 1, v0, v1));
            mockEmit.mockClear();

            // Second patch should also apply (version should be 1 now)
            const v2 = { name: "c", count: 0 };
            act(() => sendPatch(1, 2, v1, v2));

            // Should NOT have requested sync
            expect(mockEmit).not.toHaveBeenCalledWith("sync-1", expect.any(String));
            expect(result.current.document).toEqual(v2);
        });

        it("FIXED: hash should use stableStringify for consistency with server", () => {
            // Bug: Web hook used JSON.stringify while server used stableStringify.
            // This caused hash mismatches when key order differed.
            const { result } = renderHook(() =>
                useSharedDocument<TestDoc>({ namespace: "/test" })
            );

            // Document with keys in non-alphabetical order on server
            const doc = { count: 5, name: "test" };
            const docReordered = { name: "test", count: 5 };

            // Hash should be the same regardless of key order
            const hash1 = hashDocument(doc);
            const hash2 = hashDocument(docReordered);
            expect(hash1).toBe(hash2);

            act(() => {
                mockSocket.trigger("document-init", { version: 0, document: doc });
            });
            mockEmit.mockClear();

            // Patch with reordered keys but same hash should work
            act(() => {
                mockSocket.trigger("document-patch", {
                    fromVersion: 0,
                    toVersion: 1,
                    operations: [{ op: "replace", path: "/name", value: "updated" }],
                    integrityCheck: hashDocument({ name: "updated", count: 5 }),
                });
            });

            expect(mockEmit).not.toHaveBeenCalledWith("sync-1", expect.any(String));
            expect(result.current.document?.name).toBe("updated");
        });

        it("FIXED: malformed patch should not crash the hook", () => {
            // Bug: applyPatch had no try/catch, causing the entire handler to crash
            renderHook(() =>
                useSharedDocument<TestDoc>({ namespace: "/test" })
            );

            act(() => {
                mockSocket.trigger("document-init", {
                    version: 0,
                    document: { name: "test", count: 0 },
                });
            });

            expect(() => {
                act(() => {
                    mockSocket.trigger("document-patch", {
                        fromVersion: 0,
                        toVersion: 1,
                        operations: [{ op: "move", from: "/nonexistent", path: "/name" }],
                        integrityCheck: "irrelevant",
                    });
                });
            }).not.toThrow();
        });
    });


    // ────────────────────────────────────────────────────────────────
    // 7. Optimistic Update + Server Echo
    // ────────────────────────────────────────────────────────────────
    describe("Optimistic Update + Server Echo", () => {

        it("client update followed by server echo should not double-apply", () => {
            const { result } = renderHook(() =>
                useSharedDocument<TestDoc>({ namespace: "/test" })
            );

            const initial = { name: "test", count: 0 };
            act(() => {
                mockSocket.trigger("document-init", { version: 0, document: initial });
            });

            // Client optimistically updates
            act(() => {
                result.current.updateDocument((doc) => {
                    doc.name = "clientUpdate";
                });
            });
            mockEmit.mockClear();

            // Server echoes the patch back
            // fromVersion=0 but client is at 1 → version mismatch for normal apply
            // toVersion=1 === client version → "already applied" check
            const serverDoc = { name: "clientUpdate", count: 0 };
            act(() => {
                mockSocket.trigger("document-patch", {
                    fromVersion: 0,
                    toVersion: 1,
                    operations: [{ op: "replace", path: "/name", value: "clientUpdate" }],
                    integrityCheck: hashDocument(serverDoc),
                });
            });

            // Should NOT request sync (already applied)
            expect(mockEmit).not.toHaveBeenCalledWith("sync-1", expect.any(String));
            expect(result.current.document).toEqual(serverDoc);
        });

        it("server modification of optimistic update should correct document via pre-optimistic fallback", () => {
            const { result } = renderHook(() =>
                useSharedDocument<TestDoc>({ namespace: "/test" })
            );

            const initial = { name: "test", count: 0 };
            act(() => {
                mockSocket.trigger("document-init", { version: 0, document: initial });
            });

            // Client optimistically updates
            act(() => {
                result.current.updateDocument((doc) => {
                    doc.name = "clientVersion";
                });
            });
            mockEmit.mockClear();

            // Server sends back DIFFERENT operations (schema validation modified the document)
            const serverDoc = { name: "server-modified", count: 0 };
            act(() => {
                mockSocket.trigger("document-patch", {
                    fromVersion: 0,
                    toVersion: 1,
                    operations: [{ op: "replace", path: "/name", value: "server-modified" }],
                    integrityCheck: hashDocument(serverDoc),
                });
            });

            // Should NOT request sync — pre-optimistic fallback resolves the mismatch
            expect(mockEmit).not.toHaveBeenCalledWith("sync-1", expect.any(String));
            // Document should be corrected to the server's authoritative version
            expect(result.current.document).toEqual(serverDoc);
        });

        it("echo with server-added fields should correct document without sync", () => {
            interface ExtendedDoc { name: string; count: number; extra?: string }
            const { result } = renderHook(() =>
                useSharedDocument<ExtendedDoc>({ namespace: "/test" })
            );

            const initial: ExtendedDoc = { name: "test", count: 0 };
            act(() => {
                mockSocket.trigger("document-init", { version: 0, document: initial });
            });

            // Client updates name
            act(() => {
                result.current.updateDocument((doc) => {
                    doc.name = "updated";
                });
            });
            mockEmit.mockClear();

            // Server's schema added a default "extra" field during validation
            const serverDoc: ExtendedDoc = { name: "updated", count: 0, extra: "default" };
            act(() => {
                mockSocket.trigger("document-patch", {
                    fromVersion: 0,
                    toVersion: 1,
                    operations: [
                        { op: "replace", path: "/name", value: "updated" },
                        { op: "add", path: "/extra", value: "default" },
                    ],
                    integrityCheck: hashDocument(serverDoc),
                });
            });

            expect(mockEmit).not.toHaveBeenCalledWith("sync-1", expect.any(String));
            expect(result.current.document).toEqual(serverDoc);
        });

        it("subsequent patches after echo correction should apply normally", () => {
            const { result } = renderHook(() =>
                useSharedDocument<TestDoc>({ namespace: "/test" })
            );

            const initial = { name: "test", count: 0 };
            act(() => {
                mockSocket.trigger("document-init", { version: 0, document: initial });
            });

            // Client optimistically updates
            act(() => {
                result.current.updateDocument((doc) => {
                    doc.name = "clientVersion";
                });
            });

            // Server echo with modified operations
            const serverDocV1 = { name: "server-modified", count: 0 };
            act(() => {
                mockSocket.trigger("document-patch", {
                    fromVersion: 0,
                    toVersion: 1,
                    operations: [{ op: "replace", path: "/name", value: "server-modified" }],
                    integrityCheck: hashDocument(serverDocV1),
                });
            });
            mockEmit.mockClear();

            // Another client sends a patch at version 1 → should apply normally
            const serverDocV2 = { name: "server-modified", count: 42 };
            act(() => sendPatch(1, 2, serverDocV1, serverDocV2));

            expect(mockEmit).not.toHaveBeenCalledWith("sync-1", expect.any(String));
            expect(result.current.document).toEqual(serverDocV2);
        });
    });


    // ────────────────────────────────────────────────────────────────
    // 8. Stress / Edge Cases
    // ────────────────────────────────────────────────────────────────
    describe("Stress / Edge Cases", () => {

        it("100 sequential patches should maintain consistency", () => {
            const { result } = renderHook(() =>
                useSharedDocument<TestDoc>({ namespace: "/test" })
            );

            let current: TestDoc = { name: "start", count: 0 };
            act(() => {
                mockSocket.trigger("document-init", { version: 0, document: current });
            });

            for (let i = 0; i < 100; i++) {
                const next = { name: `v${i + 1}`, count: i + 1 };
                act(() => sendPatch(i, i + 1, current, next));
                current = next;
            }

            expect(result.current.document).toEqual({ name: "v100", count: 100 });
        });

        it("alternating init and patches should maintain consistency", () => {
            const { result } = renderHook(() =>
                useSharedDocument<TestDoc>({ namespace: "/test" })
            );

            act(() => {
                mockSocket.trigger("document-init", {
                    version: 0,
                    document: { name: "a", count: 0 },
                });
            });

            act(() => sendPatch(0, 1, { name: "a", count: 0 }, { name: "b", count: 0 }));

            act(() => {
                mockSocket.trigger("sync-2", {
                    version: 5,
                    document: { name: "c", count: 10 },
                });
            });

            act(() => sendPatch(5, 6, { name: "c", count: 10 }, { name: "d", count: 10 }));

            expect(result.current.document).toEqual({ name: "d", count: 10 });
        });
    });

    // ────────────────────────────────────────────────────────────────
    // Disabled hook (enabled: false)
    // ────────────────────────────────────────────────────────────────
    describe("enabled flag", () => {

        it("enabled: false connects NO socket (useSocketConnection gets null) and keeps the default document", () => {
            vi.mocked(useSocketConnection).mockImplementation(((namespace: string | null) =>
                namespace === null
                    ? [null, mockEmit]
                    : [mockSocket as unknown as ReturnType<typeof useSocketConnection>[0], mockEmit]
            ) as typeof useSocketConnection);

            const { result } = renderHook(() =>
                useSharedDocument<TestDoc>({
                    namespace: "/workflowJob/j1",
                    enabled: false,
                    defaultDocument: { name: "initial", count: 0 },
                })
            );

            expect(vi.mocked(useSocketConnection)).toHaveBeenCalledWith(null, { disconnectOnUnmount: true });
            // No listeners were attached anywhere — especially not on the
            // root "/" socket.
            expect(mockSocket.listenerCount("document-init")).toBe(0);
            expect(mockSocket.listenerCount("connect")).toBe(0);
            expect(result.current.document).toEqual({ name: "initial", count: 0 });
        });

        it("enabled: true (default) passes the namespace through", () => {
            renderHook(() => useSharedDocument<TestDoc>({ namespace: "/workflowJob/j1" }));
            expect(vi.mocked(useSocketConnection)).toHaveBeenCalledWith("/workflowJob/j1", { disconnectOnUnmount: true });
        });
    });


    // ────────────────────────────────────────────────────────────────
    // Two patches in flight (derived field / fast typing) — the reported bug
    // ────────────────────────────────────────────────────────────────
    describe("Two patches in flight", () => {

        const emittedPatches = () =>
            mockEmit.mock.calls.filter(c => c[0] === "document-patch").map(c => c[1]);

        it("echo of the first patch does NOT force a resync and the second survives (id path)", () => {
            const { result } = renderHook(() => useSharedDocument<TestDoc>({ namespace: "/test" }));
            act(() => mockSocket.trigger("document-init", { version: 0, document: { name: "", count: 0 } }));
            mockEmit.mockClear();

            // Two optimistic writes before any echo — a label edit plus the field
            // that derives itself from it, in the same tick.
            act(() => result.current.updateDocument(d => { d.name = "d"; }));
            act(() => result.current.updateDocument(d => { d.count = 1; }));

            expect(result.current.getVersion()).toBe(2);
            expect(result.current.document).toEqual({ name: "d", count: 1 });

            const [p1, p2] = emittedPatches();
            expect(p1.fromVersion).toBe(0);
            expect(p2.fromVersion).toBe(1);
            expect(typeof p1.id).toBe("string");
            mockEmit.mockClear();

            // Echo of P1 (0->1). The old handler was at version 2 here, matched
            // neither branch, and emitted sync-1 — which a stale sync-2 could then
            // answer, dropping P2.
            act(() => mockSocket.trigger("document-patch", {
                id: p1.id, fromVersion: 0, toVersion: 1,
                operations: [{ op: "replace", path: "/name", value: "d" }],
                integrityCheck: hashDocument({ name: "d", count: 0 }),
            }));
            expect(mockEmit).not.toHaveBeenCalledWith("sync-1", expect.anything());
            expect(result.current.document).toEqual({ name: "d", count: 1 });

            // Echo of P2 (1->2).
            act(() => mockSocket.trigger("document-patch", {
                id: p2.id, fromVersion: 1, toVersion: 2,
                operations: [{ op: "replace", path: "/count", value: 1 }],
                integrityCheck: hashDocument({ name: "d", count: 1 }),
            }));
            expect(mockEmit).not.toHaveBeenCalledWith("sync-1", expect.anything());
            expect(result.current.document).toEqual({ name: "d", count: 1 });
            expect(result.current.getVersion()).toBe(2);
        });

        it("falls back to the version/FIFO floor when the server does not mirror the id", () => {
            const { result } = renderHook(() => useSharedDocument<TestDoc>({ namespace: "/test" }));
            act(() => mockSocket.trigger("document-init", { version: 0, document: { name: "", count: 0 } }));
            act(() => result.current.updateDocument(d => { d.name = "d"; }));
            act(() => result.current.updateDocument(d => { d.count = 1; }));
            mockEmit.mockClear();

            // Echoes without an id — own-echo detection must use the version floor.
            act(() => mockSocket.trigger("document-patch", {
                fromVersion: 0, toVersion: 1,
                operations: [{ op: "replace", path: "/name", value: "d" }],
                integrityCheck: hashDocument({ name: "d", count: 0 }),
            }));
            act(() => mockSocket.trigger("document-patch", {
                fromVersion: 1, toVersion: 2,
                operations: [{ op: "replace", path: "/count", value: 1 }],
                integrityCheck: hashDocument({ name: "d", count: 1 }),
            }));

            expect(mockEmit).not.toHaveBeenCalledWith("sync-1", expect.anything());
            expect(result.current.document).toEqual({ name: "d", count: 1 });
            expect(result.current.getVersion()).toBe(2);
        });

        it("adopts the server's normalized ops on the first echo and keeps the second edit", () => {
            const { result } = renderHook(() => useSharedDocument<TestDoc>({ namespace: "/test" }));
            act(() => mockSocket.trigger("document-init", { version: 0, document: { name: "", count: 0 } }));
            act(() => result.current.updateDocument(d => { d.name = "d"; }));
            act(() => result.current.updateDocument(d => { d.count = 1; }));
            const [p1, p2] = emittedPatches();
            mockEmit.mockClear();

            // Server normalised the first patch (e.g. upper-cased) — the echo
            // carries the server's own ops, not what the client sent.
            act(() => mockSocket.trigger("document-patch", {
                id: p1.id, fromVersion: 0, toVersion: 1,
                operations: [{ op: "replace", path: "/name", value: "D" }],
                integrityCheck: hashDocument({ name: "D", count: 0 }),
            }));
            expect(mockEmit).not.toHaveBeenCalledWith("sync-1", expect.anything());
            // Normalisation applied AND the still-pending second edit preserved.
            expect(result.current.document).toEqual({ name: "D", count: 1 });

            act(() => mockSocket.trigger("document-patch", {
                id: p2.id, fromVersion: 1, toVersion: 2,
                operations: [{ op: "replace", path: "/count", value: 1 }],
                integrityCheck: hashDocument({ name: "D", count: 1 }),
            }));
            expect(mockEmit).not.toHaveBeenCalledWith("sync-1", expect.anything());
            expect(result.current.document).toEqual({ name: "D", count: 1 });
        });
    });
});
