import TestSetup from "../../../test/TestSetup.js";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import ContentService from "../content/ContentService.js";
import ContentGenerator from "../../../test/ContentGenerator.js";
import ContentResolver from "../../resolvers/ContentResolver.js";
import FilterService from "./FilterService.js";

/**
 * Regression: filtering a multiple-of-referenceBackwards field (e.g.
 * addresses by customer). FieldReferenceBackwards.validate(undefined)
 * returns the FORWARD-FIELD hid — the $lookup marker persisted on content
 * records. When the operator value fields adopted the ITEMS field's type,
 * that marker leaked into filter documents as a phantom `$eq`/`$ne` for
 * every unused operator slot (`$eq X && $ne X` matches nothing → every
 * such filter returned 0 hits).
 */
describe("FilterSchema — multiple of referenceBackwards", () => {
    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: "repro" });
    const REF_FIELD_HID = "Field__reference.657b2407a7c3fb2008e1c21c";
    const BACK_FIELD_HID = "Field__referenceBackwards.657ae104c395b5ba722ac695";

    beforeAll(async () => {
        test.addConfiguration(bundle);
        test.addConfiguration({
            ...ConfigurationGenerator.fields.fieldReference({ type: "Content__repro__addresses" }),
            _hid: REF_FIELD_HID,
            bundle: bundle._hid.toString(),
            name: "customerAddressRef",
            label: "Address",
        });
        test.addConfiguration({
            _hid: BACK_FIELD_HID,
            type: "field",
            fieldType: "referenceBackwards",
            bundle: bundle._hid.toString(),
            name: "addressCustomerBack",
            label: "Customer",
            reference: {
                type: "Content__repro__customers",
                field: REF_FIELD_HID,
                fieldKey: "addresses",
                multiple: true,
            },
        });
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "customers",
            fields: {
                name: ConfigurationGenerator.fields.fieldString(),
                addresses: {
                    ...ConfigurationGenerator.fields.fieldMultiple(ConfigurationGenerator.fields.fieldString()),
                    items: REF_FIELD_HID,
                    optional: true,
                },
            },
        });
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "addresses",
            fields: {
                name: ConfigurationGenerator.fields.fieldString(),
                customers: {
                    ...ConfigurationGenerator.fields.fieldMultiple(ConfigurationGenerator.fields.fieldString()),
                    items: BACK_FIELD_HID,
                    optional: true,
                },
            },
        });
        // Inline-def twin pair for the DB ROUNDTRIP test: the test boot
        // does not register Mongo models for entities whose fields are
        // standalone by-ref configs (schemas do — the filter-build test
        // above covers that shape).
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "customers2",
            fields: {
                name: ConfigurationGenerator.fields.fieldString(),
                addresses: {
                    ...ConfigurationGenerator.fields.fieldMultiple(ConfigurationGenerator.fields.fieldString()),
                    items: {
                        ...ConfigurationGenerator.fields.fieldReference({ type: "Content__repro__addresses2" }),
                        name: "customerAddressRef2",
                        label: "Address",
                    },
                    optional: true,
                },
            },
        });
        test.addConfiguration({
            ...ConfigurationGenerator.entities.entity(),
            bundle: bundle._hid.toString(),
            name: "addresses2",
            fields: {
                name: ConfigurationGenerator.fields.fieldString(),
                customers: {
                    ...ConfigurationGenerator.fields.fieldMultiple(ConfigurationGenerator.fields.fieldString()),
                    items: {
                        type: "field",
                        fieldType: "referenceBackwards",
                        bundle: bundle._hid.toString(),
                        name: "addressCustomerBack2",
                        label: "Customer",
                        reference: {
                            type: "Content__repro__customers2",
                            field: "Field__reference.657b2407a7c3fb2008e1c2ff",
                            fieldKey: "addresses",
                            multiple: true,
                        },
                    },
                    optional: true,
                },
            },
        });
        await test.enableMongoAdapter();
        await test.beforeAll();
    });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => { await test.beforeEach(); });
    afterEach(async () => { await test.afterEach(); });

    it("finds and counts by backwards filter; by-id reads carry the virtual field", async () => {
        const user = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content", ["all"]),
        ]));
        const address = await ContentResolver.getInstance().createContent({
            user, bundle: "repro", entity: "addresses2", content: { name: "Main street" },
        });
        const customer = await ContentResolver.getInstance().createContent({
            user, bundle: "repro", entity: "customers2",
            content: { name: "ACME", addresses: [String(address._hid)] },
        });

        const found = await ContentResolver.getInstance().findContent({
            user, bundle: "repro", entity: "addresses2",
            filter: { _hid: "", fields: { customers: { $in: [String(customer._hid)] } } } as never,
        });
        expect(found.data).toHaveLength(1);
        expect(String(found.data[0]._hid)).toBe(String(address._hid));
        // The COUNT walks the same lookup (the rewritten `customers._id`
        // filter key previously skipped it and reported 0).
        expect(found.length).toBe(1);

        // By-id reads resolve the virtual field like list reads do — the
        // reference widget re-checks its selected value against the filter
        // client-side and used to clear valid selections.
        const byId = await ContentResolver.getInstance().getContentById({
            user, bundle: "repro", entity: "addresses2", id: String(address._hid),
        });
        expect(byId.customers).toEqual([String(customer._hid)]);
    });

    it("builds a $in filter WITHOUT phantom $eq/$ne marker conditions", () => {
        const schema = ContentService.getInstance().getContentSchemaByName("repro", "addresses");
        const customerHid = "Content__repro__customers.657b2407a7c3fb2008e1c200";

        const built = FilterService.getInstance().getFilterSchema(schema).build({
            _hid: "",
            fields: { customers: { $in: [customerHid] } },
        } as never);

        // The hid value must survive UNCONVERTED (the adapter converts to
        // ObjectId + rewrites the path for the $lookup later) and the unused
        // operator slots must stay ABSENT.
        expect(built.values.fields).toEqual({
            customers: { $in: [customerHid] },
        });
    });
});
