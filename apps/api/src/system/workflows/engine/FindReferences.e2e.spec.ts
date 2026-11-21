import type { IWorkflow } from "../Workflow.js";
import type User from "../../user/User.js";
import ConfigurationGenerator from "../../../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../../../test/ContentGenerator.js";
import TestSetup from "../../../../test/TestSetup.js";
import SocketService from "../../../api/websocket/SocketService.js";
import ContentResolver from "../../../resolvers/ContentResolver.js";
import InMemorySearchAdapter from "../../../adapters/search/InMemorySearchAdapter.js";
import { setSearchEngine } from "../../search/SearchEngineFactory.js";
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
 * @file End-to-end runs of the Find references node on Mongo and the in-memory search: a sender
 * address and a labelled number find one customer, a shared address stays ambiguous, a pattern
 * written by its format and a value in a nested document path find an inquiry, and a full-text
 * rule scores by relevance — each through the engine as a manual-trigger workflow, with the
 * outputs a later node reads.
 */
describe("Find references node e2e", () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: "refs" });
    let counter = 0;

    beforeAll(async () => {
        const gen = ConfigurationGenerator.fields;
        test.addConfiguration(bundle);
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "customers",
            search: { enabled: true },
            fields: {
                name: gen.fieldString(),
                email: { ...gen.fieldString(), optional: true },
                customerNumber: { ...gen.fieldString(), optional: true },
            },
        });
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "inquiries",
            fields: {
                number: gen.fieldString(),
                contact: { ...gen.fieldDocument({ email: { ...gen.fieldString(), optional: true } }), optional: true },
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
    afterEach(async () => {
        setSearchEngine(undefined);
        await test.afterEach();
    });

    function privilegedUser(): User {
        return test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
        ]));
    }

    /** Runs one Find references node on the manual trigger's data and returns its outputs. */
    async function find(user: User, node: Record<string, unknown>, data: Record<string, unknown>): Promise<Record<string, unknown>> {
        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: `findrefs${counter++}`,
            label: "Find references",
            nodes: [
                { id: "start", nodeType: "workflow/trigger/manual" },
                { id: "find", nodeType: "workflow/data/findReferences", ...node },
            ],
            edges: [{ from: "start", to: "find" }],
        } as unknown as IWorkflow, "test");
        const job = await WorkflowTriggerService.getInstance().triggerManually({ workflow, userHid: user._hid.toString(), data });
        await RunnerHost.getInstance().drainOnce();
        const done = await JobStore.getInstance().getById(job!._id);
        expect(done?.status).toBe("done");
        return (done?.context.nodes as Record<string, Record<string, unknown>>).find;
    }

    async function customer(user: User, content: Record<string, unknown>): Promise<string> {
        const created = await ContentResolver.getInstance().createContent({ user, bundle: "refs", entity: "customers", content });
        return String(created._hid);
    }

    const customerRules = {
        bundle: "refs",
        entity: "customers",
        matchers: [
            { kind: "value", field: "email", weight: 0.9 },
            { kind: "pattern", field: "customerNumber", pattern: "Kd\\.?-?Nr\\.?:?\\s*(\\d{5})" },
        ],
    };
    const customerInputs = {
        text: "{{context(trigger:data/text)}}",
        values: ["{{context(trigger:data/from)}}"],
    };

    it("finds one customer by the sender address and a labelled number, and leaves a shared address ambiguous", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const bergfeld = await customer(user, { name: "Bergfeld GmbH", email: "info@bergfeld.example", customerNumber: "01234" });
        await customer(user, { name: "Weber Druck", email: "shared@example.org", customerNumber: "03000" });
        await customer(user, { name: "Weber Papier", email: "shared@example.org", customerNumber: "03001" });

        const found = await find(user, { config: customerRules, inputs: customerInputs }, { from: "info@bergfeld.example", text: "Hallo, Kd-Nr. 01234" });
        expect(found).toMatchObject({ status: "found", hid: bergfeld, score: 1, hids: [bergfeld] });
        expect(found.reason).toBe("email = \"info@bergfeld.example\"; customerNumber = \"01234\" (found \"Kd-Nr. 01234\")");

        const shared = await find(user, { config: customerRules, inputs: customerInputs }, { from: "shared@example.org", text: "" });
        expect(shared).toMatchObject({ status: "ambiguous", score: 0.9 });
        expect(shared).not.toHaveProperty("hid");
        expect(shared.hids).toHaveLength(2);

        const none = await find(user, { config: customerRules, inputs: customerInputs }, { from: "nobody@example.org", text: "Kd-Nr. 09999" });
        expect(none).toEqual({ status: "none", score: 0, candidates: [], hids: [] });
    });

    it("finds an inquiry by a formatted pattern and by a value in a nested document path", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const inquiry = await ContentResolver.getInstance().createContent({
            user, bundle: "refs", entity: "inquiries",
            content: { number: "A-2644001", contact: { email: "kunde@example.org" } },
        });
        await ContentResolver.getInstance().createContent({
            user, bundle: "refs", entity: "inquiries",
            content: { number: "A-2644002", contact: { email: "kunde@example.org" } },
        });

        const outputs = await find(user, {
            config: {
                bundle: "refs",
                entity: "inquiries",
                matchers: [
                    { kind: "pattern", field: "number", pattern: "\\bA[-\\s]?(\\d{7})\\b", format: "A-$1" },
                    { kind: "value", field: "contact.email", weight: 0.6 },
                ],
            },
            inputs: { text: "{{context(trigger:data/text)}}", values: "{{context(trigger:data/from)}}" },
        }, { text: "AW: Ihr Angebot a2644001", from: "kunde@example.org" });

        // The number decides; the address alone (two inquiries at 0.6) would not.
        expect(outputs).toMatchObject({ status: "found", hid: String(inquiry._hid), score: 1 });
        expect(outputs.candidates).toHaveLength(2);
        expect((outputs.candidates as Array<{ score: number }>)[1].score).toBe(0.6);
    });

    it("scores a full-text hit by its relevance", async () => {
        const user = privilegedUser();
        test.spy(UserService.getInstance(), "getUserById").mockResolvedValue(user);
        const bergfeld = await customer(user, { name: "Bergfeld GmbH" });
        const engine = new InMemorySearchAdapter();
        setSearchEngine(engine);
        await engine.defineIndex("content__refs__customers", { filterableAttributes: ["_hid", "_type"] });
        await engine.upsert("content__refs__customers", [
            { _hid: bergfeld, _type: "refs__customers", name: "Bergfeld GmbH" },
            { _hid: "Content__refs__customers.6ae25576153ddd14329aa503", _type: "refs__customers", name: "Bergfeld Papier" },
        ]);

        const outputs = await find(user, {
            config: { bundle: "refs", entity: "customers", matchers: [{ kind: "search", field: "name" }] },
            inputs: { terms: ["{{context(trigger:data/name)}}"] },
        }, { name: "Bergfeld GmbH" });

        // Every word must match: "Bergfeld Papier" lacks "GmbH".
        expect(outputs).toMatchObject({ status: "found", hid: bergfeld, score: 1, hids: [bergfeld] });
        expect(outputs.reason).toBe("name ~ \"Bergfeld GmbH\" (1.00)");
    });
});
