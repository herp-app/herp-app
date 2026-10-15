import { jest } from "@jest/globals";
import type { IEventLog } from "../system/eventLogs/EventLog.js";
import type Role from "../system/user/Role.js";
import type User from "../system/user/User.js";
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import EventLogService from "../system/eventLogs/EventLogService.js";
import { emitContentEvent } from "../system/eventLogs/emitContentEvent.js";
import EventLogResolver, { socketEventValues } from "./EventLogResolver.js";
import FormCollaborationResolver from "./FormCollaborationResolver.js";
import WorkflowResolver from "./WorkflowResolver.js";
import WorkflowTaskResolver from "./WorkflowTaskResolver.js";

/** Lets deliveries that wait for a user's roles settle. */
async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 20));
}

function writeContent(bundle: string, entity: string, hid: string): void {
    emitContentEvent({
        action: "update",
        bundle,
        entity,
        hid,
        before: { _hid: hid, title: "Before" },
        after: { _hid: hid, title: "After" },
        actor: "Content__system__users.6512bd43d9caa6e02c990b01",
    });
}

function announceApp(hid: string): void {
    EventLogService.getInstance().emit({ source: ["app", hid], action: "update", name: "app:update", payload: { content: hid } });
}

describe("EventLogResolver: what a subscriber of the event bus hears", () => {

    const test = new TestSetup();
    const unsubscribes: Array<() => void> = [];

    beforeAll(async () => {
        await test.beforeAll();
    });

    beforeEach(async () => {
        await test.beforeEach();
    });

    afterEach(async () => {
        for (const unsubscribe of unsubscribes.splice(0)) {
            unsubscribe();
        }
        jest.restoreAllMocks();
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    function listen(source: string[], user: User | undefined): IEventLog[] {
        const received: IEventLog[] = [];
        unsubscribes.push(EventLogResolver.getInstance().subscribe(source, () => user, (event) => received.push(event)));
        return received;
    }

    describe("socketEventValues", () => {

        it("keeps the envelope of a content event and drops the documents and the redacted paths", () => {
            const event = {
                _hid: "EventLog.6512bd43d9caa6e02c990b0a",
                source: ["content", "system", "users", "Content__system__users.6512bd43d9caa6e02c990b0b"],
                action: "update",
                name: "content:update",
                payload: {
                    content: "Content__system__users.6512bd43d9caa6e02c990b0b",
                    data: {
                        before: { realName: "Ada" },
                        after: { realName: "Ada Lovelace" },
                        redactedPaths: ["password"],
                        actor: "Content__system__users.6512bd43d9caa6e02c990b0c",
                        tenant: "t",
                    },
                },
            } as IEventLog;

            const sent = socketEventValues(event);

            expect(sent.source).toEqual(event.source);
            expect(sent.name).toBe("content:update");
            expect(sent.payload.content).toBe(event.payload.content);
            expect(sent.payload.data).toEqual({ actor: "Content__system__users.6512bd43d9caa6e02c990b0c", tenant: "t" });
            // The bus event itself is not touched.
            expect((event.payload.data as Record<string, unknown>).before).toEqual({ realName: "Ada" });
        });

        it("leaves events of other sources as they are", () => {
            const event = {
                _hid: "EventLog.6512bd43d9caa6e02c990b0d",
                source: ["workflowMessage", "Content__system__users.6512bd43d9caa6e02c990b0e"],
                action: "create",
                name: "workflow:message",
                payload: { content: "x", data: { after: "shown", message: "Hello" } },
            } as IEventLog;

            expect(socketEventValues(event)).toBe(event);
        });
    });

    it("hears nothing while there is no user", async () => {
        const received = listen([], undefined);

        writeContent("shop", "orders", "Content__shop__orders.6512bd43d9caa6e02c990b10");
        announceApp("App.6512bd43d9caa6e02c990b11");
        await settle();

        expect(received).toHaveLength(0);
    });

    it("hands a content event to a user who may read the type, without the written documents", async () => {
        const user = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content__shop__orders", ["read"]),
        ]));
        const received = listen(["content"], user);
        const hid = "Content__shop__orders.6512bd43d9caa6e02c990b12";

        writeContent("shop", "orders", hid);
        await settle();

        expect(received).toHaveLength(1);
        expect(received[0].source).toEqual(["content", "shop", "orders", hid]);
        expect(received[0].payload.content).toBe(hid);
        expect(received[0].payload.data).not.toHaveProperty("before");
        expect(received[0].payload.data).not.toHaveProperty("after");
    });

    it("withholds the content events of a type the user may not read", async () => {
        const user = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content__shop__orders", ["read"]),
        ]));
        const received = listen([], user);

        writeContent("shop", "invoices", "Content__shop__invoices.6512bd43d9caa6e02c990b13");
        writeContent("shop", "orders", "Content__shop__orders.6512bd43d9caa6e02c990b14");
        announceApp("App.6512bd43d9caa6e02c990b15");
        await settle();

        expect(received.map((event) => event.source[0] === "content" ? event.source[2] : event.source[0])).toEqual(["orders", "app"]);
    });

    it("hands a reader holding only own grants the events of their own rows, and a plain reader all", async () => {
        const owner = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content__shop__orders", ["readOwn"]),
        ]));
        const reader = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content__shop__orders", ["read"]),
        ]));
        const ownerHears = listen(["content"], owner);
        const readerHears = listen(["content"], reader);

        const order = (id: string, createdBy: string) => ({ _hid: `Content__shop__orders.${id}`, createdBy });
        const someoneElse = "Content__system__users.6512bd43d9caa6e02c990b30";
        const own = order("6512bd43d9caa6e02c990b31", owner._hid.toString());
        const foreign = order("6512bd43d9caa6e02c990b32", someoneElse);
        const handedOver = order("6512bd43d9caa6e02c990b33", owner._hid.toString());
        emitContentEvent({ action: "update", bundle: "shop", entity: "orders", hid: own._hid, before: own, after: own, actor: someoneElse });
        emitContentEvent({ action: "update", bundle: "shop", entity: "orders", hid: foreign._hid, before: foreign, after: foreign, actor: someoneElse });
        // A row that leaves the owner's reach is still announced to them, so their list refetches.
        emitContentEvent({ action: "update", bundle: "shop", entity: "orders", hid: handedOver._hid, before: handedOver, after: { ...handedOver, createdBy: someoneElse }, actor: someoneElse });
        await settle();

        expect(ownerHears.map((event) => event.payload.content)).toEqual([own._hid, handedOver._hid]);
        expect(readerHears.map((event) => event.payload.content)).toEqual([own._hid, foreign._hid, handedOver._hid]);
    });

    it("loads the roles once per user and keeps the bus order while they load", async () => {
        const user = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["read"]),
        ]));
        let release: () => void = () => undefined;
        const loaded = new Promise<void>((resolve) => { release = resolve; });
        const getRoles: () => Promise<Array<Role>> = user.getRoles.bind(user);
        const lookup = jest.spyOn(user, "getRoles").mockImplementation(async () => {
            await loaded;
            return getRoles();
        });
        const received = listen([], user);

        writeContent("shop", "orders", "Content__shop__orders.6512bd43d9caa6e02c990b16");
        announceApp("App.6512bd43d9caa6e02c990b17");
        writeContent("shop", "orders", "Content__shop__orders.6512bd43d9caa6e02c990b18");
        await settle();
        expect(received).toHaveLength(0);

        release();
        await settle();
        expect(received.map((event) => event.payload.content)).toEqual([
            "Content__shop__orders.6512bd43d9caa6e02c990b16",
            "App.6512bd43d9caa6e02c990b17",
            "Content__shop__orders.6512bd43d9caa6e02c990b18",
        ]);

        // Once the roles are known, an event goes out as it is emitted.
        writeContent("shop", "orders", "Content__shop__orders.6512bd43d9caa6e02c990b19");
        expect(received).toHaveLength(4);
        expect(lookup).toHaveBeenCalledTimes(1);
    });

    it("holds back the judged events while the roles cannot be loaded and asks again on the next one", async () => {
        const user = test.createUser(ContentGenerator.users.user());
        jest.spyOn(user, "getRoles").mockRejectedValueOnce(new Error("database unavailable"));
        const received = listen([], user);

        writeContent("shop", "orders", "Content__shop__orders.6512bd43d9caa6e02c990b1a");
        await settle();
        announceApp("App.6512bd43d9caa6e02c990b1b");
        writeContent("shop", "orders", "Content__shop__orders.6512bd43d9caa6e02c990b1c");
        await settle();

        expect(received.map((event) => event.payload.content)).toEqual([
            "App.6512bd43d9caa6e02c990b1b",
            "Content__shop__orders.6512bd43d9caa6e02c990b1c",
        ]);
    });

    it("announces a live room of an identity form only to a viewer privileged for the type", async () => {
        // The collaboration resolver registers the guard of its room announcements.
        FormCollaborationResolver.getInstance();
        const manager = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("System__identity", ["manage"]),
        ]));
        const plain = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
        ]));
        const managerHears = listen(["formCollaboration"], manager);
        const plainHears = listen(["formCollaboration"], plain);

        const announce = (bundle: string, entity: string, id: string) => EventLogService.getInstance().emit({
            source: ["formCollaboration", bundle, entity, id],
            action: "create",
            name: "formCollaboration:create",
            payload: { data: id },
        });
        announce("system", "users", "Form.6512bd43d9caa6e02c990b15__Content__system__users.6512bd43d9caa6e02c990b16");
        announce("system", "userApiKeys", "Form.6512bd43d9caa6e02c990b15__Content__system__userApiKeys.6512bd43d9caa6e02c990b17");
        announce("shop", "orders", "Form.6512bd43d9caa6e02c990b18__Content__shop__orders.6512bd43d9caa6e02c990b19");
        await settle();

        // Users rooms reach the identity manager; api-key rooms are for administrators only.
        expect(managerHears.map((event) => event.source[2]).sort()).toEqual(["orders", "users"]);
        expect(plainHears.map((event) => event.source[2])).toEqual(["orders"]);
    });

    it("announces a change of an api key or a device session only to its owner and the privileged", async () => {
        const owner = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
        ]));
        const other = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
        ]));
        const admin = test.createUser(ContentGenerator.users.user());
        const ownerHears = listen(["content"], owner);
        const otherHears = listen(["content"], other);
        const adminHears = listen(["content"], admin);

        const key = "Content__system__userApiKeys.6512bd43d9caa6e02c990b20";
        const session = "Content__system__userDevicesLoggedIn.6512bd43d9caa6e02c990b21";
        const row = (hid: string) => ({ _hid: hid, createdBy: owner._hid.toString() });
        emitContentEvent({ action: "create", bundle: "system", entity: "userApiKeys", hid: key, after: row(key), actor: owner._hid.toString() });
        emitContentEvent({ action: "delete", bundle: "system", entity: "userDevicesLoggedIn", hid: session, before: row(session), after: row(session), actor: owner._hid.toString() });
        writeContent("shop", "orders", "Content__shop__orders.6512bd43d9caa6e02c990b22");
        await settle();

        expect(ownerHears.map((event) => event.source[2])).toEqual(["userApiKeys", "userDevicesLoggedIn", "orders"]);
        expect(adminHears.map((event) => event.source[2])).toEqual(["userApiKeys", "userDevicesLoggedIn", "orders"]);
        expect(otherHears.map((event) => event.source[2])).toEqual(["orders"]);
    });

    it("delivers a workflow message, navigation or task signal only to the addressed users and role members", async () => {
        // The workflow resolvers register the guards of their signals.
        WorkflowResolver.getInstance();
        WorkflowTaskResolver.getInstance();
        const addressed = test.createUser(ContentGenerator.users.user());
        const member = test.createUser(ContentGenerator.users.user());
        const bystander = test.createUser(ContentGenerator.users.user());
        const role = String(member.roles[0]);
        const hears = (user: User) => listen([], user);
        const [addressedHears, memberHears, bystanderHears] = [hears(addressed), hears(member), hears(bystander)];

        const signal = (kind: string, recipient: string) => EventLogService.getInstance().emit({
            source: [kind, recipient],
            action: kind === "workflowNavigate" ? "navigate" : "message",
            name: `${kind}:signal`,
            payload: { content: recipient, data: { recipient } },
        });
        signal("workflowMessage", addressed._hid.toString());
        signal("workflowMessage", role);
        signal("workflowNavigate", addressed._hid.toString());
        signal("workflowTask", role);
        await settle();

        const kinds = (events: IEventLog[]) => events.map((event) => `${event.source[0]}:${event.source[1] === role ? "role" : "user"}`);
        expect(kinds(addressedHears)).toEqual(["workflowMessage:user", "workflowNavigate:user"]);
        expect(kinds(memberHears)).toEqual(["workflowMessage:role", "workflowTask:role"]);
        expect(bystanderHears).toHaveLength(0);
    });

    it("hears nothing after unsubscribing", async () => {
        const user = test.createUser(ContentGenerator.users.user());
        const received: IEventLog[] = [];
        const unsubscribe = EventLogResolver.getInstance().subscribe([], () => user, (event) => received.push(event));

        writeContent("shop", "orders", "Content__shop__orders.6512bd43d9caa6e02c990b1d");
        unsubscribe();
        writeContent("shop", "orders", "Content__shop__orders.6512bd43d9caa6e02c990b1e");
        await settle();

        expect(received).toHaveLength(0);
    });
});
