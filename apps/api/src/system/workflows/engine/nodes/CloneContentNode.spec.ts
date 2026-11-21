import type { IWorkflowNode } from "herp-types";
import { hidPattern } from "herp-types";
import type { INodeExecuteArgs } from "../NodeType.js";
import type { JobContext } from "../JobContext.js";
import type Workflow from "../../Workflow.js";
import type User from "../../../user/User.js";
import type { IFieldKeyValue } from "../../../fields/fields/FieldKeyValue.js";
import type { IFieldSerial } from "../../../fields/fields/FieldSerial.js";
import type { IValues } from "../../../fields/BaseCollection.js";
import { newItemHid } from "herp-types/utils";
import ConfigurationGenerator from "../../../../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../../../../test/ContentGenerator.js";
import TestSetup from "../../../../../test/TestSetup.js";
import SocketService from "../../../../api/websocket/SocketService.js";
import ContentResolver from "../../../../resolvers/ContentResolver.js";
import ContentService from "../../../content/ContentService.js";
import { cloneContentValues } from "../../../content/cloneContentValues.js";
import HerpId from "../../../utils/idProvider/IdProvider.js";
import { CloneContentNode } from "./CloneContentNode.js";

/**
 * @file The Clone data node against a real content store: the clone drops identity, audit and
 * create-assigned values, keeps the tenant and plain references, regenerates the ids of embedded
 * sub-records together with the bindings pointing at them (linear in the record size; a content
 * record's hid used as an item id stays, and so do the references to that record), applies `set` /
 * `unset`, reads with the job's identity (no read permission → fails with the reason) and rejects
 * unknown fields at save time and at runtime.
 */

// Content events go out via the events socket namespace — irrelevant here.
const socketStub = { getNamespace: () => ({ emit: () => {}, sendEvent: () => {} }) };
SocketService.getInstance = (() => socketStub) as unknown as typeof SocketService.getInstance;

const TENANT = "Content__system__tenants.aaaaaaaaaaaaaaaaaaaaaaaa";
const SYSTEM_BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

interface IPosition { _hid?: string; label?: string; quantity?: number }
interface IOrderValues {
    _hid?: string;
    title?: string;
    code?: string;
    note?: string;
    customer?: string;
    tenant?: string;
    focus?: string;
    tags?: string[];
    address?: { _hid?: string; street?: string; city?: string };
    positions?: IPosition[];
    bindings?: Record<string, string>;
    blocks?: Array<{ _hid?: string; size?: { width?: number } }>;
    [key: string]: unknown;
}

describe("CloneContentNode", () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: "shop" });

    const serialField: IFieldSerial = {
        _hid: new HerpId("Field__serial").toString(),
        bundle: SYSTEM_BUNDLE,
        type: "field",
        fieldType: "serial",
        name: "code",
        label: "Code",
        format: "{{generate(12;abcdef0123456789)}}",
    };
    const bindingsField: IFieldKeyValue = {
        _hid: new HerpId("Field__keyValue").toString(),
        bundle: SYSTEM_BUNDLE,
        type: "field",
        fieldType: "keyValue",
        name: "bindings",
        label: "Bindings",
        optional: true,
        items: ConfigurationGenerator.fields.fieldString(),
    };

    beforeAll(async () => {
        test.addConfiguration(bundle);
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "customers",
            fields: { name: ConfigurationGenerator.fields.fieldString() },
        });
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "orders",
            disableTenantScope: false,
            fields: {
                title: ConfigurationGenerator.fields.fieldString(),
                code: serialField,
                note: { ...ConfigurationGenerator.fields.fieldString(), optional: true },
                customer: ConfigurationGenerator.fields.fieldReference({ type: "Content__shop__customers" }),
                focus: { ...ConfigurationGenerator.fields.fieldString(), optional: true },
                tags: { ...ConfigurationGenerator.fields.fieldMultiple(ConfigurationGenerator.fields.fieldString()), optional: true },
                address: ConfigurationGenerator.fields.fieldDocument({
                    street: ConfigurationGenerator.fields.fieldString(),
                    city: ConfigurationGenerator.fields.fieldString(),
                }),
                positions: {
                    ...ConfigurationGenerator.fields.fieldMultiple(ConfigurationGenerator.fields.fieldDocument({
                        label: ConfigurationGenerator.fields.fieldString(),
                        quantity: ConfigurationGenerator.fields.fieldNumber(),
                    })),
                    options: { stableItemIds: true },
                },
                bindings: bindingsField,
                // Calculation-style blocks: a stable-id multiple of block items.
                blocks: {
                    ...ConfigurationGenerator.fields.fieldMultiple(ConfigurationGenerator.fields.fieldBlock({
                        size: ConfigurationGenerator.fields.fieldDocument({ width: ConfigurationGenerator.fields.fieldNumber() }),
                    })),
                    optional: true,
                    options: { stableItemIds: true },
                },
            },
        });
        await test.enableMongoAdapter();
        await test.beforeAll();
    });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => { await test.beforeEach(); });
    afterEach(async () => { await test.afterEach(); });

    function privilegedUser(): User {
        return test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
        ]));
    }

    function executeArgs(user: User, inputs: Record<string, unknown>, config: Record<string, unknown> = {}): INodeExecuteArgs {
        const node: IWorkflowNode = { id: "clone1", nodeType: "workflow/data/clone" };
        return {
            workflow: { name: "clonespec" } as unknown as Workflow,
            node,
            config: { bundle: "shop", entity: "orders", ...config },
            inputs,
            context: { data: { trigger: {} } } as unknown as JobContext,
            jobId: "job-1",
            user,
            resuming: false,
            subgraph: { runIteration: async () => undefined },
            log: () => undefined,
        };
    }

    /** An order with every structure the clone has to handle: a serial, a reference, a
     *  document with its own hid, stable-id positions and bindings keyed by a position id. */
    async function createOrder(user: User): Promise<{ order: IOrderValues; customerHid: string; firstItem: string }> {
        const customer = await ContentResolver.getInstance().createContent({
            user, bundle: "shop", entity: "customers", content: { name: "ACME" },
        });
        const firstItem = newItemHid();
        const secondItem = newItemHid();
        const order = await ContentResolver.getInstance().createContent({
            user, bundle: "shop", entity: "orders", tenant: TENANT,
            content: {
                title: "Order 1",
                customer: String(customer._hid),
                focus: firstItem,
                tags: ["rush", "gift"],
                address: { _hid: new HerpId("Address").toString(), street: "Main St 1", city: "Springfield" },
                positions: [
                    { _hid: firstItem, label: "Shirt", quantity: 2 },
                    { _hid: secondItem, label: "Cap", quantity: 1 },
                ],
                bindings: { [`${firstItem}/quantity`]: "{{context(hostContext:/qty)}}" },
                blocks: [{ _hid: newItemHid(), size: { width: 10 } }],
            },
        });
        return { order: order as IOrderValues, customerHid: String(customer._hid), firstItem };
    }

    describe("execute", () => {
        it("drops identity, audit and create-assigned values, keeps tenant and references, regenerates nested hids", async () => {
            const user = privilegedUser();
            const { order, customerHid, firstItem } = await createOrder(user);
            expect(order.code).toMatch(/^[0-9a-f]{12}$/);

            const outcome = await new CloneContentNode().execute(executeArgs(user, { id: String(order._hid) }));
            const clone = outcome.outputs?.content as IOrderValues;
            const source = outcome.outputs?.source as IOrderValues;

            // Identity, audit, read decorations and the generated serial stay with the original.
            for (const key of ["_hid", "_id", "_can", "_label", "createdBy", "createdAt", "updatedBy", "updatedAt", "deleted", "code"]) {
                expect(clone).not.toHaveProperty(key);
            }
            // The copy lands in the source's tenant; references stay plain hids (shallow).
            expect(clone.tenant).toBe(TENANT);
            expect(clone.customer).toBe(customerHid);
            expect(clone.title).toBe("Order 1");
            expect(clone.tags).toEqual(["rush", "gift"]);

            // Embedded sub-records get fresh ids of the same type …
            const sourcePositions = source.positions ?? [];
            const clonePositions = clone.positions ?? [];
            expect(clonePositions.map(p => p.label)).toEqual(["Shirt", "Cap"]);
            clonePositions.forEach((position, index) => {
                expect(position._hid).toMatch(hidPattern("Item"));
                expect(position._hid).not.toBe(sourcePositions[index]._hid);
            });
            expect(clone.address?.street).toBe("Main St 1");
            expect(clone.address?._hid).toMatch(hidPattern("Address"));
            expect(clone.address?._hid).not.toBe(source.address?._hid);
            expect(clone.blocks?.[0]?.size?.width).toBe(10);
            expect(clone.blocks?.[0]?._hid).toMatch(hidPattern("Item"));
            expect(clone.blocks?.[0]?._hid).not.toBe(source.blocks?.[0]?._hid);
            // … and every reference to them inside the record follows (bindings key, plain value).
            const newFirst = clonePositions[0]._hid;
            expect(Object.keys(clone.bindings ?? {})).toEqual([`${newFirst}/quantity`]);
            expect(clone.focus).toBe(newFirst);

            // `source` is the original as read, untouched by the clone.
            expect(source._hid).toBe(String(order._hid));
            expect(sourcePositions[0]._hid).toBe(firstItem);
            expect(source.focus).toBe(firstItem);
        });

        it("keeps an embedded _hid that is a content record's hid, and every reference to that record", async () => {
            const user = privilegedUser();
            const customer = await ContentResolver.getInstance().createContent({
                user, bundle: "shop", entity: "customers", content: { name: "ACME" },
            });
            const customerHid = String(customer._hid);
            // An item built from a fetched record carries that record's hid as its own.
            const order = await ContentResolver.getInstance().createContent({
                user, bundle: "shop", entity: "orders", tenant: TENANT,
                content: {
                    title: "Order 2",
                    customer: customerHid,
                    address: { street: "Main St 1", city: "Springfield" },
                    positions: [{ _hid: customerHid, label: "From record", quantity: 1 }, { label: "Plain", quantity: 2 }],
                },
            }) as IOrderValues;

            const outcome = await new CloneContentNode().execute(executeArgs(user, { id: String(order._hid) }));
            const clone = outcome.outputs?.content as IOrderValues;
            // The reference still names the real customer, not a made-up record of its type.
            expect(clone.customer).toBe(customerHid);
            expect(clone.positions?.[0]?._hid).toBe(customerHid);
            // A real sub-record id is still regenerated.
            expect(clone.positions?.[1]?._hid).toMatch(hidPattern("Item"));
            expect(clone.positions?.[1]?._hid).not.toBe(order.positions?.[1]?._hid);
        });

        it("remaps the ids of a record with thousands of items in linear time", () => {
            const schema = ContentService.getInstance().getContentSchemaByName("shop", "orders");
            const now = Date.now();
            // Items created over time (distinct id prefixes) — the worst case for a regex
            // alternating all remapped ids.
            const positions: IPosition[] = Array.from({ length: 5000 }, (_, index) => ({
                _hid: newItemHid(now - index * 7919_000),
                label: `Line ${index}`,
                quantity: index,
            }));
            const lastId = positions[positions.length - 1]._hid as string;
            const record = {
                _hid: new HerpId("Content__shop__orders").toString(),
                title: "Big order",
                focus: lastId,
                positions,
                bindings: { [`${lastId}/quantity`]: "{{context(hostContext:/qty)}}" },
            } as unknown as IValues;

            const started = Date.now();
            const clone = cloneContentValues(schema, record) as IOrderValues;
            expect(Date.now() - started).toBeLessThan(2000);

            const ids = (clone.positions ?? []).map(p => p._hid);
            expect(new Set(ids).size).toBe(5000);
            const sourceIds = new Set(positions.map(p => p._hid));
            expect(ids.some(id => sourceIds.has(id))).toBe(false);
            const newLast = ids[ids.length - 1];
            expect(clone.focus).toBe(newLast);
            expect(Object.keys(clone.bindings ?? {})).toEqual([`${newLast}/quantity`]);
        });

        it("applies unset, then set (an empty value clears the field)", async () => {
            const user = privilegedUser();
            const { order } = await createOrder(user);
            await ContentResolver.getInstance().updateContent({
                user, bundle: "shop", entity: "orders", id: String(order._hid), content: { note: "keep?" }, tenant: TENANT,
            });

            const outcome = await new CloneContentNode().execute(executeArgs(user, {
                id: String(order._hid),
                unset: ["tags", "title"],
                set: { title: "Copy of Order 1", note: null },
            }));
            const clone = outcome.outputs?.content as IOrderValues;
            expect(clone.title).toBe("Copy of Order 1");
            expect(clone).not.toHaveProperty("tags");
            expect(clone).not.toHaveProperty("note");
            expect(clone.customer).toBeDefined();
        });

        it("fails with the reason on unknown fields and wrong input types", async () => {
            const user = privilegedUser();
            const { order } = await createOrder(user);
            const id = String(order._hid);
            const node = new CloneContentNode();

            await expect(node.execute(executeArgs(user, { id, set: { nope: 1 } })))
                .rejects.toThrow('the field "nope" in `set` is not a field of shop/orders');
            await expect(node.execute(executeArgs(user, { id, unset: ["createdBy"] })))
                .rejects.toThrow('the field "createdBy" in `unset`');
            await expect(node.execute(executeArgs(user, { id, set: "title=x" })))
                .rejects.toThrow("Clone node input `set` must be an object");
            await expect(node.execute(executeArgs(user, { id, unset: [3] })))
                .rejects.toThrow("Clone node input `unset` must be a list of field names");
            await expect(node.execute(executeArgs(user, {})))
                .rejects.toThrow("Clone node requires a string `id` input");
        });

        it("fails with the reason when the source is missing", async () => {
            const user = privilegedUser();
            const missing = new HerpId("Content__shop__orders").toString();
            await expect(new CloneContentNode().execute(executeArgs(user, { id: missing })))
                .rejects.toThrow(`Clone node could not read shop/orders record ${missing}`);
        });

        it("reads with the job's identity: a user without read permission fails with the reason", async () => {
            const { order } = await createOrder(privilegedUser());
            const outsider = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content__shop__customers", ["read"]),
            ]));

            await expect(new CloneContentNode().execute(executeArgs(outsider, { id: String(order._hid) })))
                .rejects.toThrow(/Clone node could not read shop\/orders record .*permission/);
        });
    });

    describe("validateConfig", () => {
        const workflow = { name: "clonespec" } as unknown as Workflow;
        const configured = (inputs: Record<string, unknown>, config: Record<string, unknown> = {}): IWorkflowNode => ({
            id: "clone1",
            nodeType: "workflow/data/clone",
            config: { bundle: "shop", entity: "orders", ...config },
            inputs,
        });

        it("accepts known fields, tenant and runtime-resolved names", () => {
            const node = new CloneContentNode();
            expect(() => node.validateConfig(configured({
                id: "{{context(trigger:data/id)}}",
                set: { title: "Copy", tenant: TENANT, "{{context(vars:key)}}": 1 },
                unset: ["tags", "{{context(vars:field)}}"],
            }), workflow)).not.toThrow();
            // A whole-input expression resolves at runtime only.
            expect(() => node.validateConfig(configured({ set: "{{context(vars:overrides)}}" }), workflow)).not.toThrow();
        });

        it("rejects unknown fields in set and unset", () => {
            const node = new CloneContentNode();
            expect(() => node.validateConfig(configured({ set: { titel: "Copy" } }), workflow))
                .toThrow('node "clone1": the field "titel" in `set` is not a field of shop/orders');
            expect(() => node.validateConfig(configured({ unset: ["_hid"] }), workflow))
                .toThrow('the field "_hid" in `unset`');
        });

        it("rejects an unknown entity binding", () => {
            expect(() => new CloneContentNode().validateConfig(configured({}, { entity: "nothing" }), workflow))
                .toThrow('references the unknown entity "nothing" in bundle "shop"');
        });
    });
});
