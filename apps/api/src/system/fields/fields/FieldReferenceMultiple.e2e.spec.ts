import type User from "../../user/User.js";
import mongoose from "mongoose";
import ConfigurationGenerator from "../../../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../../../test/ContentGenerator.js";
import TestSetup from "../../../../test/TestSetup.js";
import MongoAdapter from "../../../adapters/MongoAdapter.js";
import ContentResolver from "../../../resolvers/ContentResolver.js";
import UsageResolver from "../../../resolvers/UsageResolver.js";
import TimelineService from "../../timelines/TimelineService.js";
import UsageService from "../../usages/UsageService.js";
import HerpId from "../../utils/idProvider/IdProvider.js";

/**
 * @file End-to-end runs on Mongo of a generic link list — a list of referenceMultiple naming no
 * type, as an app ships it without knowing the installation's entities: it links records of any
 * entity and refuses anything else, a filter on it finds the records linking a hid (and a
 * populated read resolves the linked records), "used in" counts and lists them, a timeline source on it shows them on the linked record, and a backwards
 * field reads them from the linked side. A link to an entity there is none of (any more) is
 * refused on a write, and one stored before keeps the record readable, populated or not.
 */
/** A referenceMultiple as Mongo stores it. */
interface IStoredLink {
    _objectId: mongoose.Types.ObjectId;
    _document?: mongoose.Types.ObjectId;
    _type: string;
    _model?: string;
}

describe("A list of referenceMultiple links naming no type, end to end", () => {

    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: "linking" });
    const bundleHid = bundle._hid.toString();
    const gen = ConfigurationGenerator.fields;
    const anyRecord = { type: "field" as const, bundle: bundleHid, fieldType: "referenceMultiple" as const, name: "link", label: "Link", optional: true };
    const mails = {
        ...ConfigurationGenerator.entities.entity(),
        bundle: bundleHid,
        name: "mails",
        fields: {
            subject: gen.fieldString(),
            links: { ...gen.fieldMultiple(anyRecord), name: "links", label: "Links", optional: true, index: true },
        },
    };

    beforeAll(async () => {
        test.addConfiguration(bundle);
        test.addConfiguration(mails);
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundleHid,
            name: "customers",
            fields: {
                name: gen.fieldString(),
                mails: {
                    ...gen.fieldMultiple(gen.fieldString()),
                    optional: true,
                    items: {
                        type: "field",
                        fieldType: "referenceBackwards",
                        bundle: bundleHid,
                        name: "customerMails",
                        label: "Mails",
                        reference: {
                            type: "Content__linking__mails",
                            field: "Field__referenceMultiple.657b2407a7c3fb2008e1c2ff",
                            fieldKey: "links",
                            multiple: true,
                        },
                    },
                },
            },
        });
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundleHid,
            name: "orders",
            fields: { number: gen.fieldString() },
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

    async function create(user: User, entity: string, content: Record<string, unknown>): Promise<string> {
        const created = await ContentResolver.getInstance().createContent({ user, bundle: "linking", entity, content });
        return String(created._hid);
    }

    /** A customer, an order, and three mails: linking both, the order only, nothing. */
    async function seed(user: User): Promise<{ customer: string; order: string; both: string; orderOnly: string; none: string }> {
        const customer = await create(user, "customers", { name: "ACME" });
        const order = await create(user, "orders", { number: "A-1" });
        const both = await create(user, "mails", { subject: "both", links: [customer, order] });
        const orderOnly = await create(user, "mails", { subject: "order only", links: [order] });
        const none = await create(user, "mails", { subject: "none" });
        return { customer, order, both, orderOnly, none };
    }

    it("links records of any entity and refuses a hid that is no content record", async () => {
        const user = privilegedUser();
        const { customer, both } = await seed(user);

        const read = await ContentResolver.getInstance().getContentById({ user, bundle: "linking", entity: "mails", id: both });
        expect(read.links).toHaveLength(2);
        expect(read.links).toContain(customer);

        await expect(create(user, "mails", { subject: "bad", links: ["Field__string.657b2407a7c3fb2008e1c2aa"] })).rejects.toThrow();
    });

    it("finds the records linking a hid, through $eq, $in and $ne", async () => {
        const user = privilegedUser();
        const { customer, order, both, orderOnly, none } = await seed(user);
        const find = async (fields: Record<string, unknown>) => (await ContentResolver.getInstance().findContent({
            user, bundle: "linking", entity: "mails", filter: { _hid: "", fields } as never,
        })).data.map((mail) => String(mail._hid)).sort();

        expect(await find({ links: { $eq: customer } })).toEqual([both]);
        expect(await find({ links: { $eq: order } })).toEqual([both, orderOnly].sort());
        expect(await find({ links: { $in: [customer] } })).toEqual([both]);
        expect(await find({ links: { $ne: customer } })).toEqual([orderOnly, none].sort());

        // A populated list read resolves the linked records of both entities.
        const populated = await ContentResolver.getInstance().findContent({
            user, bundle: "linking", entity: "mails", filter: { _hid: "", fields: { links: { $eq: customer } } } as never, populateLevel: 1,
        });
        expect(populated.data).toHaveLength(1);
        expect(JSON.stringify(populated.data[0].links)).toContain("ACME");
        expect(JSON.stringify(populated.data[0].links)).toContain("A-1");
    });

    it("counts and lists the usages of a record of any entity at the link list", async () => {
        const user = privilegedUser();
        const { customer, order, both, orderOnly } = await seed(user);

        expect(UsageService.getInstance().collectReferenceSites("Content__linking__orders"))
            .toEqual(expect.arrayContaining([expect.objectContaining({ bundle: "linking", entity: "mails", path: "links" })]));
        expect(UsageService.getInstance().collectReferenceSites("Content__system__users").some((site) => site.entity === "mails")).toBe(true);
        expect(await UsageService.getInstance().countUsages(customer)).toBe(1);
        expect(await UsageService.getInstance().countUsages(order)).toBe(2);

        const usages = await UsageResolver.getInstance().usages({ user, hid: order });
        const group = usages.data.find((site) => site.entity === "mails" && site.path === "links");
        expect(group?.contents.map((mail) => String(mail._hid)).sort()).toEqual([both, orderOnly].sort());
        expect(group).toMatchObject({ readable: 2, total: 2, hidden: 0 });
    });

    it("shows the linking records on the linked record's timeline", async () => {
        const user = privilegedUser();
        const { customer, order, both, orderOnly } = await seed(user);
        const timeline = async (parent: string) => (await TimelineService.getInstance().getTimeline(parent, {
            versions: false,
            comments: false,
            plugins: [{ entity: mails._hid, parentReferenceField: "links", datetimeField: "createdAt" }] as never,
        })).entries.map((entry) => entry.hid).sort();

        expect(await timeline(customer)).toEqual([both]);
        expect(await timeline(order)).toEqual([both, orderOnly].sort());
    });

    it("reads the linking records through a backwards field on the linked side", async () => {
        const user = privilegedUser();
        const { customer, both } = await seed(user);

        const read = await ContentResolver.getInstance().getContentById({ user, bundle: "linking", entity: "customers", id: customer });
        expect(read.mails).toEqual([both]);
    });

    // An entity that went away (removed, its app uninstalled, its schema broken) leaves its model
    // unregistered: populating a link to it threw MissingSchemaError and failed every populated read.
    it("keeps a record holding a link to an entity there is none of readable and editable", async () => {
        const user = privilegedUser();
        const { customer, both } = await seed(user);
        const ghost = "Content__ghost__things.5e46457051e6aab371ec6670";

        // Stored before the entity went away: written past the validation.
        const ghostId = new mongoose.Types.ObjectId(new HerpId(ghost).toHexString());
        const stored = await MongoAdapter.getInstance().getNativeDb().collection<{ links: Array<IStoredLink> }>("linking__mails").updateOne(
            { _id: new mongoose.Types.ObjectId(new HerpId(both).toHexString()) },
            { $push: { links: { _objectId: ghostId, _document: ghostId, _type: "Content__ghost__things", _model: "ghost__things" } } },
        );
        expect(stored.modifiedCount).toBe(1);

        const listed = await ContentResolver.getInstance().findContent({
            user, bundle: "linking", entity: "mails", filter: { _hid: "", fields: { links: { $eq: customer } } } as never, populateLevel: 1,
        });
        expect(listed.data.map((mail) => String(mail._hid))).toEqual([both]);
        expect(JSON.stringify(listed.data[0].links)).toContain("ACME");
        expect(JSON.stringify(listed.data[0].links)).toContain(ghost);

        const read = await ContentResolver.getInstance().getContentById({ user, bundle: "linking", entity: "mails", id: both, populateLevel: 1 });
        expect(JSON.stringify(read.links)).toContain("A-1");
        expect(JSON.stringify(read.links)).toContain(ghost);

        const unpopulated = await ContentResolver.getInstance().getContentById({ user, bundle: "linking", entity: "mails", id: both });
        expect(unpopulated.links).toEqual(expect.arrayContaining([customer, ghost]));

        // An update of another field validates the whole record again — the stored link passes.
        await ContentResolver.getInstance().updateContent({ user, bundle: "linking", entity: "mails", id: both, content: { subject: "changed" } });
        const changed = await ContentResolver.getInstance().getContentById({ user, bundle: "linking", entity: "mails", id: both });
        expect(changed.subject).toBe("changed");
        expect(changed.links).toEqual(expect.arrayContaining([customer, ghost]));
    });
});
