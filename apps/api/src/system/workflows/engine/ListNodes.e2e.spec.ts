import type { IWorkflow } from "../Workflow.js";
import type User from "../../user/User.js";
import ConfigurationGenerator from "../../../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../../../test/ContentGenerator.js";
import TestSetup from "../../../../test/TestSetup.js";
import SocketService from "../../../api/websocket/SocketService.js";
import ContentResolver from "../../../resolvers/ContentResolver.js";
import WorkflowConfigService from "../WorkflowConfigService.js";
import WorkflowTriggerService from "./WorkflowTriggerService.js";
import NodeTypeService from "./NodeTypeService.js";
import JobStore from "./JobStore.js";
import RunnerHost from "./RunnerHost.js";
import UserService from "../../user/UserService.js";

// Content events go out via the events socket namespace — irrelevant here.
const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

/**
 * @file End-to-end run of the list nodes through the engine: a New list built from values and
 * pills (an unresolved pill and a null left out), two Add to list nodes merging without
 * duplicates into a record's list field — one taking a whole list from a pill, one adding at the
 * start — a Remove from list by index, and an Update node writing the merged list back from one
 * pill. Checks the outputs in the job context and the stored record.
 */
describe("List nodes e2e", () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: "lists" });
    let counter = 0;

    beforeAll(async () => {
        const gen = ConfigurationGenerator.fields;
        test.addConfiguration(bundle);
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "mails",
            fields: {
                subject: gen.fieldString(),
                tags: { ...gen.fieldMultiple(gen.fieldString()), optional: true },
            },
        });
        await test.enableMongoAdapter();
        await test.beforeAll();
        NodeTypeService.getInstance().clear();
        NodeTypeService.getInstance().init();
        await JobStore.getInstance().init();
    });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => {
        await test.beforeEach();
        await JobStore.getInstance().init();
    });
    afterEach(async () => { await test.afterEach(); });

    function privilegedUser(): User {
        return test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
        ]));
    }

    it("builds, merges without duplicates, removes and writes a list back", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const mail = await ContentResolver.getInstance().createContent({
            user, bundle: "lists", entity: "mails", content: { subject: "Inquiry", tags: ["a", "b"] },
        });

        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `listnodes${counter++}`,
            label: "List nodes",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                {
                    id: "mail", nodeType: "workflow/data/fetch",
                    config: { bundle: "lists", entity: "mails" },
                    inputs: { id: "{{context(trigger:data/mailHid)}}" },
                },
                {
                    id: "seed", nodeType: "workflow/list/new",
                    config: { dropEmpty: true },
                    inputs: { items: ["x", "{{context(trigger:data/none)}}", "{{context(trigger:data/missing)}}", "{{context(trigger:data/first)}}"] },
                },
                {
                    id: "merge", nodeType: "workflow/list/append",
                    config: { unique: true },
                    inputs: { list: "{{context(nodes:mail/content/tags)}}", items: "{{context(trigger:data/hits)}}" },
                },
                {
                    id: "front", nodeType: "workflow/list/append",
                    config: { unique: true, position: "start" },
                    inputs: { list: "{{context(nodes:merge/list)}}", items: "{{context(nodes:seed/list)}}" },
                },
                {
                    id: "trim", nodeType: "workflow/list/remove",
                    config: { by: "index" },
                    inputs: { list: "{{context(nodes:front/list)}}", index: -1 },
                },
                {
                    id: "save", nodeType: "workflow/data/update",
                    config: { bundle: "lists", entity: "mails" },
                    inputs: { id: "{{context(nodes:mail/content/_hid)}}", content: { tags: "{{context(nodes:trim/list)}}" } },
                },
            ],
            edges: [
                { from: "start", to: "mail" },
                { from: "mail", to: "seed" },
                { from: "seed", to: "merge" },
                { from: "merge", to: "front" },
                { from: "front", to: "trim" },
                { from: "trim", to: "save" },
            ],
        } as unknown as IWorkflow, "test");

        const job = await WorkflowTriggerService.getInstance().triggerManually({
            workflow,
            userHid: user._hid.toString(),
            data: { mailHid: String(mail._hid), none: null, first: "a", hits: ["b", "c", "c", "d"] },
        });
        await RunnerHost.getInstance().drainOnce();

        const done = await JobStore.getInstance().getById(job!._id);
        expect(done?.status).toBe("done");
        const nodes = done?.context.nodes as Record<string, Record<string, unknown>>;
        // The null and the unresolved pill are left out.
        expect(nodes.seed).toEqual({ list: ["x", "a"], count: 2 });
        // "b" is already there, the second "c" repeats a new item.
        expect(nodes.merge).toEqual({ list: ["a", "b", "c", "d"], added: 2, count: 4 });
        // A whole list from one pill, at the start: only "x" is new.
        expect(nodes.front).toEqual({ list: ["x", "a", "b", "c", "d"], added: 1, count: 5 });
        expect(nodes.trim).toEqual({ list: ["x", "a", "b", "c"], removed: 1, count: 4 });

        const saved = await ContentResolver.getInstance().getContentById({
            user, bundle: "lists", entity: "mails", id: String(mail._hid),
        });
        expect(saved.tags).toEqual(["x", "a", "b", "c"]);
        expect(saved.subject).toBe("Inquiry");
    });
});
