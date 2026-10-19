import TestSetup from "../../../../test/TestSetup.js";
import ConfigurationGenerator from "../../../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../../../test/ContentGenerator.js";
import FormCollaborationNamespace from "./FormCollaborationNamespace.js";
import FormCollaborationService from "../../../system/formsCollaboration/FormCollaborationService.js";
import FormCollaboration from "../../../system/formsCollaboration/FormCollaboration.js";
import FormService from "../../../system/forms/FormService.js";
import LayoutService from "../../../system/layout/LayoutService.js";
import type { IFormCollaborationData } from "../../../system/formsCollaboration/FormCollaborationData.js";
import type User from "../../../system/user/User.js";
import { jest } from "@jest/globals";
import jwt from "jsonwebtoken";
import FormCollaborationResolver from "../../../resolvers/FormCollaborationResolver.js";
import * as Configs from "../../../serverconfig/index.js";

/**
 * @file Unit tests of FormCollaborationNamespace with mocked sockets: connection and room join,
 * patch handling, loop detection, disconnect cleanup (also with two devices of one user), error
 * handling, and a client that re-seeds the room with `document-default` right on connect.
 */

// ---- Mock Socket.io ----

class MockNamespace {
    connectionCallbacks: Function[] = [];
    name: string;

    constructor(name: string) {
        this.name = name;
    }

    on(event: string, callback: Function) {
        if (event === "connection") {
            this.connectionCallbacks.push(callback);
        }
    }

    async triggerConnection(socket: MockSocket) {
        for (const cb of this.connectionCallbacks) {
            await cb(socket);
        }
    }
}

class MockServer {
    _namespace: MockNamespace;

    of(pattern: string | RegExp): MockNamespace {
        this._namespace = new MockNamespace(pattern.toString());
        return this._namespace as any;
    }

    get namespace(): MockNamespace {
        return this._namespace;
    }
}

class MockSocket {
    User: User | undefined;
    nsp: { name: string; sockets: Map<string, any> };
    handshake: { auth: { token?: string; signature?: string } };
    token: string | undefined;
    signature: string | undefined;
    checkDisconnect: any;
    checkValidity: any;

    emittedEvents: Array<{ event: string; args: any[] }> = [];
    private eventHandlers: Map<string, Function[]> = new Map();
    middlewares: Function[] = [];

    constructor(user: User | undefined, nspName: string, socketsMap: Map<string, any>) {
        this.User = user;
        this.nsp = { name: nspName, sockets: socketsMap };
        this.handshake = { auth: {} };
        this.token = undefined;
        this.signature = undefined;
    }

    emit(event: string, ...args: any[]) {
        this.emittedEvents.push({ event, args });
    }

    on(event: string, callback: Function) {
        if (!this.eventHandlers.has(event)) {
            this.eventHandlers.set(event, []);
        }
        this.eventHandlers.get(event)!.push(callback);
    }

    use(middleware: Function) {
        this.middlewares.push(middleware);
    }

    async triggerEvent(event: string, ...args: any[]) {
        const handlers = this.eventHandlers.get(event) || [];
        for (const handler of handlers) {
            await handler(...args);
        }
    }

    /**
     * Delivers a client event the way socket.io does: through the middleware registered at its
     * arrival, then a tick later to the listeners registered by then. An event that finds no
     * listener is dropped. Resolves once the event was dispatched.
     */
    deliver(event: string, ...args: unknown[]): Promise<void> {
        const chain = [...this.middlewares];
        return new Promise<void>((resolve) => {
            const run = (index: number): void => {
                if (index >= chain.length) {
                    process.nextTick(() => {
                        for (const handler of this.eventHandlers.get(event) ?? []) {
                            handler(...args);
                        }
                        resolve();
                    });
                    return;
                }
                chain[index]([event, ...args], () => run(index + 1));
            };
            run(0);
        });
    }

    getEmitted(eventName: string) {
        return this.emittedEvents.filter(e => e.event === eventName);
    }

    hasEventHandler(event: string): boolean {
        return this.eventHandlers.has(event) && this.eventHandlers.get(event)!.length > 0;
    }

    disconnect() {
        // no-op for mock
    }
}


// ---- Helpers ----

async function waitForSocketSetup(socket: MockSocket, timeout = 5000): Promise<void> {
    const start = Date.now();
    while (Date.now() - start < timeout) {
        if (socket.getEmitted("document-init").length > 0) {
            return;
        }
        await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error("Timeout waiting for socket setup (document-init not emitted)");
}

/** Lets the socket handlers finish before the emitted events are asserted. */
async function settle(): Promise<void> {
    await new Promise(resolve => setTimeout(resolve, 0));
}

async function connectSocket(mockServer: MockServer, user: User, collaborationId: string, socketsMap: Map<string, any>): Promise<MockSocket> {
    const socket = new MockSocket(user, `/formCollaboration/${collaborationId}`, socketsMap);
    const socketId = Math.random().toString(36).substring(7);
    socketsMap.set(socketId, socket);

    await mockServer.namespace.triggerConnection(socket as any);
    await waitForSocketSetup(socket);

    return socket;
}


// ---- Test Data ----

const titleField = ConfigurationGenerator.fields.fieldString();
const descriptionField = ConfigurationGenerator.fields.fieldString();

const testDocument: IFormCollaborationData = {
    _hid: "Test.6836de879d7c8de072947781",
    collaborators: [],
    renderedFields: {
        title: {
            _hid: "Field__string.6836de879d7c8de072947781",
            changed: false,
            edits: [],
            error: undefined,
            errorShow: false,
            excluded: false,
            //@ts-ignore
            field: titleField,
            focus: [],
            hid: "Field__string.6836de879d7c8de072947781",
            initialValue: "Hello World",
            path: ["title"],
            schemaPath: ["title"],
            touched: false,
            value: "Hello World",
        },
        description: {
            _hid: "Field__string.6836de879d7c8de072947782",
            changed: false,
            edits: [],
            error: undefined,
            errorShow: false,
            excluded: false,
            //@ts-ignore
            field: descriptionField,
            focus: [],
            hid: "Field__string.6836de879d7c8de072947782",
            initialValue: "Test description",
            path: ["description"],
            schemaPath: ["description"],
            touched: false,
            value: "Test description",
        },
    },
    initialContent: {
        _hid: "Test.12345",
        title: "Hello World",
        description: "Test description",
    }
};


// ---- Tests ----

describe("FormCollaborationNamespace", () => {

    const test = new TestSetup();
    let form;
    let mockServer: MockServer;


    beforeAll(async () => {
        const entity = ConfigurationGenerator.entities.entity();
        test.addConfiguration(entity);

        await test.beforeAll();

        form = ConfigurationGenerator.forms.user();
        test.configurations.push(form);

        await LayoutService.getInstance().init();
        await FormService.getInstance().init();

        // Test data uses title/description fields which don't exist in the users entity schema.
        // Prevent contentFieldSchema from being set so setValues uses the forEachValueDeep fallback.
        test.spy(FormCollaboration.prototype, 'setContentFieldSchema');
        test.mocks.FormCollaboration.setContentFieldSchema.mockImplementation(() => {});
    });

    beforeEach(async () => {
        await test.beforeEach();
        for (const collab of FormCollaborationService.getInstance().getCollaborations()) {
            collab.delete();
        }
        mockServer = new MockServer();
        new FormCollaborationNamespace(mockServer as any);
    });

    afterEach(async () => {
        for (const collab of FormCollaborationService.getInstance().getCollaborations()) {
            collab.delete();
        }
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });


    // The fixture form edits users, and the room of a user record opens only for a viewer
    // privileged for users (FormCollaborationResolver): the participants hold the delegable
    // identity permission.
    function createUser() {
        return test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("FormCollaboration", ["join", "read", "change"]),
            ContentGenerator.users.permission("Content__system__users", ["read", "update"]),
            ContentGenerator.users.permission("System__identity", ["manage"]),
        ]));
    }

    function getCollaborationId(suffix = "123456") {
        return `${form._hid}__Content__system__users.${suffix}`;
    }


    describe("socket connection", () => {

        it("should emit document-init on single socket connection", async () => {
            const user = createUser();
            const collaborationId = getCollaborationId();
            const socketsMap = new Map();

            const socket = await connectSocket(mockServer, user, collaborationId, socketsMap);

            const initEvents = socket.getEmitted("document-init");
            expect(initEvents).toHaveLength(1);
            expect(initEvents[0].args[0]).toHaveProperty("version");
            expect(initEvents[0].args[0]).toHaveProperty("document");
        });


        it("should emit presence-update on connection", async () => {
            const user = createUser();
            const collaborationId = getCollaborationId();
            const socketsMap = new Map();

            const socket = await connectSocket(mockServer, user, collaborationId, socketsMap);

            const presenceEvents = socket.getEmitted("presence-update");
            expect(presenceEvents.length).toBeGreaterThanOrEqual(1);
        });


        it("should not emit any events when socket has no User", async () => {
            const collaborationId = getCollaborationId();
            const socketsMap = new Map();

            const socket = new MockSocket(undefined, `/formCollaboration/${collaborationId}`, socketsMap);

            await mockServer.namespace.triggerConnection(socket as any);
            await new Promise(resolve => setTimeout(resolve, 100));

            expect(socket.getEmitted("document-init")).toHaveLength(0);
            expect(socket.getEmitted("presence-update")).toHaveLength(0);
        });


        it("should register all expected client event handlers", async () => {
            const user = createUser();
            const collaborationId = getCollaborationId();
            const socketsMap = new Map();

            const socket = await connectSocket(mockServer, user, collaborationId, socketsMap);

            expect(socket.hasEventHandler("document-default")).toBe(true);
            expect(socket.hasEventHandler("document-patch")).toBe(true);
            expect(socket.hasEventHandler("sync-1")).toBe(true);
            expect(socket.hasEventHandler("presence-ping")).toBe(true);
            expect(socket.hasEventHandler("set-values")).toBe(true);
            expect(socket.hasEventHandler("disconnect")).toBe(true);
        });


        it("should handle two sockets from different users in the same collaboration", async () => {
            const user1 = createUser();
            const user2 = createUser();
            const collaborationId = getCollaborationId();
            const socketsMap = new Map();

            const socket1 = await connectSocket(mockServer, user1, collaborationId, socketsMap);
            const socket2 = await connectSocket(mockServer, user2, collaborationId, socketsMap);

            expect(socket1.getEmitted("document-init")).toHaveLength(1);
            expect(socket2.getEmitted("document-init")).toHaveLength(1);

            const collaboration = FormCollaborationService.getInstance().getCollaboration(collaborationId);
            expect(collaboration.users.size).toBe(2);
        });


        it("does not re-sync the first device when a second device of the same user joins", async () => {
            const user = createUser();
            const collaborationId = getCollaborationId();
            const socketsMap = new Map();

            const phone = await connectSocket(mockServer, user, collaborationId, socketsMap);
            phone.triggerEvent("document-default", testDocument);
            await settle();
            phone.emittedEvents = [];

            const desktop = await connectSocket(mockServer, user, collaborationId, socketsMap);

            expect(desktop.getEmitted("document-init")).toHaveLength(1);
            expect(phone.getEmitted("sync-2")).toHaveLength(0);
        });


        it("should reuse existing collaboration for second socket", async () => {
            const user1 = createUser();
            const user2 = createUser();
            const collaborationId = getCollaborationId();
            const socketsMap = new Map();

            await connectSocket(mockServer, user1, collaborationId, socketsMap);

            const collabAfterFirst = FormCollaborationService.getInstance().getCollaboration(collaborationId);

            await connectSocket(mockServer, user2, collaborationId, socketsMap);

            const collabAfterSecond = FormCollaborationService.getInstance().getCollaboration(collaborationId);

            expect(collabAfterFirst).toBe(collabAfterSecond);
        });

    });


    describe("message receiving", () => {

        it("should set initial document via document-default", async () => {
            const user = createUser();
            const collaborationId = getCollaborationId();
            const socketsMap = new Map();

            const socket = await connectSocket(mockServer, user, collaborationId, socketsMap);

            socket.triggerEvent("document-default", testDocument);

            const collaboration = FormCollaborationService.getInstance().getCollaboration(collaborationId);
            expect(collaboration.document.renderedFields).toHaveProperty("title");
            const renderedFields = collaboration.document.renderedFields as Record<string, { value?: unknown }>;
            expect(renderedFields.title.value).toBe("Hello World");
        });


        it("should handle document-patch and emit document-patch back", async () => {
            const user = createUser();
            const collaborationId = getCollaborationId();
            const socketsMap = new Map();

            const socket = await connectSocket(mockServer, user, collaborationId, socketsMap);
            socket.triggerEvent("document-default", testDocument);

            socket.emittedEvents = [];

            socket.triggerEvent("document-patch", {
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/renderedFields/title/value", value: "Updated Title" }],
            });
            await settle();

            const patchEvents = socket.getEmitted("document-patch");
            expect(patchEvents).toHaveLength(1);
        });


        it("should ignore null patch in document-patch handler", async () => {
            const user = createUser();
            const collaborationId = getCollaborationId();
            const socketsMap = new Map();

            const socket = await connectSocket(mockServer, user, collaborationId, socketsMap);
            socket.triggerEvent("document-default", testDocument);

            socket.emittedEvents = [];

            socket.triggerEvent("document-patch", null);
            await settle();

            expect(socket.getEmitted("document-patch")).toHaveLength(0);
        });


        it("should emit sync-2 when sync-1 hash does not match", async () => {
            const user = createUser();
            const collaborationId = getCollaborationId();
            const socketsMap = new Map();

            const socket = await connectSocket(mockServer, user, collaborationId, socketsMap);
            socket.triggerEvent("document-default", testDocument);

            socket.emittedEvents = [];

            socket.triggerEvent("sync-1", "wrong-hash-value");

            const syncEvents = socket.getEmitted("sync-2");
            expect(syncEvents).toHaveLength(1);
            expect(syncEvents[0].args[0]).toHaveProperty("version");
            expect(syncEvents[0].args[0]).toHaveProperty("document");
        });


        it("should not emit sync-2 when sync-1 hash matches", async () => {
            const user = createUser();
            const collaborationId = getCollaborationId();
            const socketsMap = new Map();

            const socket = await connectSocket(mockServer, user, collaborationId, socketsMap);
            socket.triggerEvent("document-default", testDocument);

            const collaboration = FormCollaborationService.getInstance().getCollaboration(collaborationId);
            const userDoc = collaboration.users.get(user._hid.toString());
            const correctHash = userDoc.getStateHash();

            socket.emittedEvents = [];

            socket.triggerEvent("sync-1", correctHash);

            expect(socket.getEmitted("sync-2")).toHaveLength(0);
        });


        it("should apply values via set-values event", async () => {
            const user = createUser();
            const collaborationId = getCollaborationId();
            const socketsMap = new Map();

            const socket = await connectSocket(mockServer, user, collaborationId, socketsMap);
            socket.triggerEvent("document-default", testDocument);

            const collaboration = FormCollaborationService.getInstance().getCollaboration(collaborationId);

            socket.emittedEvents = [];

            socket.triggerEvent("set-values", { title: "Set via setValues" });
            await settle();

            // setValues generates a patch internally, which triggers onChange
            expect(socket.getEmitted("document-patch")).toHaveLength(1);
            const renderedFields = collaboration.document.renderedFields as Record<string, { value?: unknown }>;
            expect(renderedFields.title.value).toBe("Set via setValues");
        });


        it("should handle presence-ping and update presence", async () => {
            const user = createUser();
            const collaborationId = getCollaborationId();
            const socketsMap = new Map();

            const socket = await connectSocket(mockServer, user, collaborationId, socketsMap);

            const collaboration = FormCollaborationService.getInstance().getCollaboration(collaborationId);
            expect(collaboration.presence.length).toBeGreaterThanOrEqual(1);

            const lastSeenBefore = collaboration.presence[0].lastSeen;

            await new Promise(resolve => setTimeout(resolve, 50));

            socket.triggerEvent("presence-ping");

            const lastSeenAfter = collaboration.presence[0].lastSeen;
            expect(lastSeenAfter.getTime()).toBeGreaterThanOrEqual(lastSeenBefore.getTime());
        });

    });


    describe("function call counting (loop detection)", () => {

        it("should trigger onChange exactly once per patch on single socket", async () => {
            const user = createUser();
            const collaborationId = getCollaborationId();
            const socketsMap = new Map();

            const socket = await connectSocket(mockServer, user, collaborationId, socketsMap);
            socket.triggerEvent("document-default", testDocument);

            socket.emittedEvents = [];

            socket.triggerEvent("document-patch", {
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/renderedFields/title/value", value: "Patch 1" }],
            });
            await settle();

            expect(socket.getEmitted("document-patch")).toHaveLength(1);

            socket.triggerEvent("document-patch", {
                fromVersion: 1,
                toVersion: 2,
                operations: [{ op: "replace", path: "/renderedFields/title/value", value: "Patch 2" }],
            });
            await settle();

            expect(socket.getEmitted("document-patch")).toHaveLength(2);

            socket.triggerEvent("document-patch", {
                fromVersion: 2,
                toVersion: 3,
                operations: [{ op: "replace", path: "/renderedFields/description/value", value: "Patch 3" }],
            });
            await settle();

            expect(socket.getEmitted("document-patch")).toHaveLength(3);
        });


        it("should trigger onChange exactly once per patch on receiving socket", async () => {
            const user1 = createUser();
            const user2 = createUser();
            const collaborationId = getCollaborationId();
            const socketsMap = new Map();

            const socket1 = await connectSocket(mockServer, user1, collaborationId, socketsMap);
            const socket2 = await connectSocket(mockServer, user2, collaborationId, socketsMap);

            socket1.triggerEvent("document-default", testDocument);
            await new Promise(resolve => setTimeout(resolve, 50));

            socket1.emittedEvents = [];
            socket2.emittedEvents = [];

            socket1.triggerEvent("document-patch", {
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/renderedFields/title/value", value: "From User1" }],
            });
            await settle();

            expect(socket1.getEmitted("document-patch")).toHaveLength(1);
            expect(socket2.getEmitted("document-patch")).toHaveLength(1);
        });


        it("should not create loops when both sockets send alternating patches", async () => {
            const user1 = createUser();
            const user2 = createUser();
            const collaborationId = getCollaborationId();
            const socketsMap = new Map();

            const socket1 = await connectSocket(mockServer, user1, collaborationId, socketsMap);
            const socket2 = await connectSocket(mockServer, user2, collaborationId, socketsMap);

            socket1.triggerEvent("document-default", testDocument);
            await new Promise(resolve => setTimeout(resolve, 50));

            socket1.emittedEvents = [];
            socket2.emittedEvents = [];

            // User1 sends patch
            socket1.triggerEvent("document-patch", {
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/renderedFields/title/value", value: "User1 Edit" }],
            });
            await settle();

            // User2 sends patch
            socket2.triggerEvent("document-patch", {
                fromVersion: 1,
                toVersion: 2,
                operations: [{ op: "replace", path: "/renderedFields/description/value", value: "User2 Edit" }],
            });
            await settle();

            // Each socket should receive exactly 2 document-patch events (one per edit), no more
            expect(socket1.getEmitted("document-patch")).toHaveLength(2);
            expect(socket2.getEmitted("document-patch")).toHaveLength(2);
        });


        it("should not emit extra sync-2 events during sequential patches", async () => {
            const user = createUser();
            const collaborationId = getCollaborationId();
            const socketsMap = new Map();

            const socket = await connectSocket(mockServer, user, collaborationId, socketsMap);
            socket.triggerEvent("document-default", testDocument);

            socket.emittedEvents = [];

            for (let i = 0; i < 5; i++) {
                socket.triggerEvent("document-patch", {
                    fromVersion: i,
                    toVersion: i + 1,
                    operations: [{ op: "replace", path: "/renderedFields/title/value", value: `Patch ${i}` }],
                });
                await settle();
            }

            expect(socket.getEmitted("document-patch")).toHaveLength(5);
            expect(socket.getEmitted("sync-2")).toHaveLength(0);
        });


        it("should fire presence-update only the expected number of times on connection", async () => {
            const user1 = createUser();
            const user2 = createUser();
            const collaborationId = getCollaborationId();
            const socketsMap = new Map();

            const socket1 = await connectSocket(mockServer, user1, collaborationId, socketsMap);

            // Count presence-update events from socket1 after initial connection
            const presenceCountAfterFirstJoin = socket1.getEmitted("presence-update").length;

            const socket2 = await connectSocket(mockServer, user2, collaborationId, socketsMap);

            // Socket2 should have at least 1 presence-update (its own connection notification)
            expect(socket2.getEmitted("presence-update").length).toBeGreaterThanOrEqual(1);

            // Socket1 may get additional presence-update from user2 joining (via onPresentChange)
            const presenceCountAfterSecondJoin = socket1.getEmitted("presence-update").length;
            expect(presenceCountAfterSecondJoin).toBeGreaterThanOrEqual(presenceCountAfterFirstJoin);
        });

    });


    describe("disconnect", () => {

        it("should leave user on disconnect", async () => {
            const user = createUser();
            const collaborationId = getCollaborationId();
            const socketsMap = new Map();

            const socket = await connectSocket(mockServer, user, collaborationId, socketsMap);

            const collaboration = FormCollaborationService.getInstance().getCollaboration(collaborationId);
            expect(collaboration.users.size).toBe(1);

            socketsMap.clear();
            await socket.triggerEvent("disconnect", "transport close");

            // Room should be deleted since it was the last socket
            expect(FormCollaborationService.getInstance().getCollaboration(collaborationId)).toBeUndefined();
        });


        it("should not delete room when other sockets remain", async () => {
            const user1 = createUser();
            const user2 = createUser();
            const collaborationId = getCollaborationId();
            const socketsMap = new Map();

            const socket1 = await connectSocket(mockServer, user1, collaborationId, socketsMap);
            const socket2 = await connectSocket(mockServer, user2, collaborationId, socketsMap);

            expect(socketsMap.size).toBe(2);

            // Remove only one socket from map
            const firstKey = socketsMap.keys().next().value;
            socketsMap.delete(firstKey);

            await socket1.triggerEvent("disconnect", "transport close");

            // Room should still exist since socket2 is still connected
            const collaboration = FormCollaborationService.getInstance().getCollaboration(collaborationId);
            expect(collaboration).toBeDefined();
        });


        it("should delete room when the last socket disconnects", async () => {
            const user1 = createUser();
            const user2 = createUser();
            const collaborationId = getCollaborationId();
            const socketsMap = new Map();

            const socket1 = await connectSocket(mockServer, user1, collaborationId, socketsMap);
            const socket2 = await connectSocket(mockServer, user2, collaborationId, socketsMap);

            // Disconnect first socket
            const firstKey = socketsMap.keys().next().value;
            socketsMap.delete(firstKey);
            await socket1.triggerEvent("disconnect", "transport close");

            expect(FormCollaborationService.getInstance().getCollaboration(collaborationId)).toBeDefined();

            // Disconnect second socket (last one)
            socketsMap.clear();
            await socket2.triggerEvent("disconnect", "transport close");

            expect(FormCollaborationService.getInstance().getCollaboration(collaborationId)).toBeUndefined();
        });


        it("keeps the other device of the same user live when one disconnects", async () => {
            const user = createUser();
            const collaborationId = getCollaborationId();
            const socketsMap = new Map();

            const phone = await connectSocket(mockServer, user, collaborationId, socketsMap);
            const desktop = await connectSocket(mockServer, user, collaborationId, socketsMap);
            phone.triggerEvent("document-default", testDocument);
            await settle();

            const phoneKey = socketsMap.keys().next().value;
            socketsMap.delete(phoneKey);
            await phone.triggerEvent("disconnect", "transport close");

            const collaboration = FormCollaborationService.getInstance().getCollaboration(collaborationId);
            expect(collaboration.users.size).toBe(1);

            phone.emittedEvents = [];
            desktop.emittedEvents = [];
            desktop.triggerEvent("document-patch", {
                fromVersion: 0,
                toVersion: 1,
                operations: [{ op: "replace", path: "/renderedFields/title/value", value: "From desktop" }],
            });
            await settle();

            expect(desktop.getEmitted("document-patch")).toHaveLength(1);
            expect(phone.getEmitted("document-patch")).toHaveLength(0);
        });


        it("leaves the document once the last device of the user disconnects", async () => {
            const owner = createUser();
            const other = createUser();
            const collaborationId = getCollaborationId();
            const socketsMap = new Map();

            const phone = await connectSocket(mockServer, owner, collaborationId, socketsMap);
            const desktop = await connectSocket(mockServer, owner, collaborationId, socketsMap);
            await connectSocket(mockServer, other, collaborationId, socketsMap);
            const [phoneKey, desktopKey] = [...socketsMap.keys()];

            socketsMap.delete(phoneKey);
            await phone.triggerEvent("disconnect", "transport close");
            socketsMap.delete(desktopKey);
            await desktop.triggerEvent("disconnect", "transport close");

            const collaboration = FormCollaborationService.getInstance().getCollaboration(collaborationId);
            expect(collaboration.users.has(owner._hid.toString())).toBe(false);
            expect(collaboration.users.size).toBe(1);
        });


        it("should handle disconnect for multiple independent collaborations", async () => {
            const user = createUser();

            const collaborationId1 = getCollaborationId("aaa");
            const collaborationId2 = getCollaborationId("bbb");

            const socketsMap1 = new Map();
            const socketsMap2 = new Map();

            const socket1 = await connectSocket(mockServer, user, collaborationId1, socketsMap1);
            const socket2 = await connectSocket(mockServer, user, collaborationId2, socketsMap2);

            // Disconnect from first collaboration
            socketsMap1.clear();
            await socket1.triggerEvent("disconnect", "transport close");

            // First collaboration gone, second still exists
            expect(FormCollaborationService.getInstance().getCollaboration(collaborationId1)).toBeUndefined();
            expect(FormCollaborationService.getInstance().getCollaboration(collaborationId2)).toBeDefined();

            // Clean up
            socketsMap2.clear();
            await socket2.triggerEvent("disconnect", "transport close");
        });

    });


    describe("a client re-seeding right on connect", () => {

        /** The document of the last authoritative state (document-init or sync-2) the socket received. */
        function lastServerDocument(socket: MockSocket): IFormCollaborationData | undefined {
            const states = socket.emittedEvents.filter((e) => e.event === "document-init" || e.event === "sync-2");
            const last: unknown = states[states.length - 1]?.args[0];
            return (last as { document?: IFormCollaborationData } | undefined)?.document;
        }

        it("seeds the fresh room after a reconnect from a document-default sent before the room joined", async () => {
            const user = createUser();
            const collaborationId = getCollaborationId("reconnect");
            const socketsMap = new Map();

            // The room's last socket leaves (the phone went to the background): the room goes.
            const before = await connectSocket(mockServer, user, collaborationId, socketsMap);
            await before.triggerEvent("document-default", testDocument);
            socketsMap.clear();
            await before.triggerEvent("disconnect", "transport close");
            expect(FormCollaborationService.getInstance().getCollaboration(collaborationId)).toBeUndefined();

            // The client reconnects and, on its connect event, re-seeds from its optimistic view.
            const reseed: IFormCollaborationData = structuredClone(testDocument);
            reseed.renderedFields.title.value = "Typed on the phone";
            const socket = new MockSocket(user, `/formCollaboration/${collaborationId}`, socketsMap);
            socket.handshake.auth.token = `Bearer ${jwt.sign({ id: user._hid.toString(), access: true }, Configs.getServerConfigs().jwtSecret, { expiresIn: 60 })}`;
            socketsMap.set("after", socket);

            // Resolving the room reads the record it edits from the database: the room joins only
            // after a round trip, while the client's connect handler has long emitted.
            const resolver = FormCollaborationResolver.getInstance();
            const resolveRoom = resolver.getCollaboration.bind(resolver);
            jest.spyOn(resolver, "getCollaboration").mockImplementation(async (params) => {
                await new Promise((resolve) => setTimeout(resolve, 20));
                return resolveRoom(params);
            });

            const connecting = mockServer.namespace.triggerConnection(socket);
            const delivered = socket.deliver("document-default", reseed);
            // It arrived before the namespace listened for it.
            expect(socket.hasEventHandler("document-default")).toBe(false);

            try {
                await connecting;
                await delivered;
                await waitForSocketSetup(socket);
                await settle();

                const collaboration = FormCollaborationService.getInstance().getCollaboration(collaborationId);
                const renderedFields = collaboration.document.renderedFields as Record<string, { value?: unknown }>;
                expect(renderedFields.title.value).toBe("Typed on the phone");
                // The client ends on the re-seeded state, not on an empty document-init.
                expect(lastServerDocument(socket)?.renderedFields?.title?.value).toBe("Typed on the phone");
                expect(socket.getEmitted("unauthenticated")).toHaveLength(0);
            } finally {
                jest.restoreAllMocks();
                clearTimeout(socket.checkValidity);
                clearTimeout(socket.checkDisconnect);
            }
        });

    });


    describe("error handling", () => {

        it("should survive a document-default that fails the schema build", async () => {
            const user = createUser();
            const collaborationId = getCollaborationId();
            const socketsMap = new Map();

            const socket = await connectSocket(mockServer, user, collaborationId, socketsMap);

            // renderedFields as non-object throws a ValidationError inside
            // FormCollaborationDataSchema.build - the handler must catch it.
            await socket.triggerEvent("document-default", { _hid: "Test.1", renderedFields: "garbage" });

            const collaboration = FormCollaborationService.getInstance().getCollaboration(collaborationId);
            expect(collaboration.document.renderedFields).toBeUndefined();

            // The socket stays functional - a valid default still initialises.
            await socket.triggerEvent("document-default", testDocument);
            const renderedFields = collaboration.document.renderedFields as Record<string, { value?: unknown }>;
            expect(renderedFields.title.value).toBe("Hello World");
        });


        it("should not emit document-init when the collaboration cannot be resolved", async () => {
            const user = createUser();
            const socketsMap = new Map();

            // No form behind this id: getCollaboration rejects, which must be
            // caught instead of surfacing as an unhandled rejection.
            const socket = new MockSocket(user, "/formCollaboration/unresolvable", socketsMap);
            socketsMap.set("s1", socket);

            await mockServer.namespace.triggerConnection(socket);
            await new Promise(resolve => setTimeout(resolve, 50));

            expect(socket.getEmitted("document-init")).toHaveLength(0);
            expect(socket.getEmitted("presence-update")).toHaveLength(0);
        });

    });

});
