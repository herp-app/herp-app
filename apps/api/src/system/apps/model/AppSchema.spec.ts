import TestSetup from "../../../../test/TestSetup.js";
import App, { type IApp } from "./App.js";
import AppSchema from "./AppSchema.js";
import AppInstanceSchema, { AppInstance } from "./AppInstanceSchema.js";
import { APP_INSTANCE_FIELDS, splitAppRecord } from "./appInstance.js";

/**
 * @file Specs for AppSchema — what an app record builds to, the installation-local fields optional,
 * the container ledger, the icon asset, the operator's optional grant to act as the user, the
 * palette entries with their checked bundle path and unique names, and whether the consented package
 * ships features — and
 * for AppInstanceSchema: the instance document's fields are the record's installation fields as
 * AppSchema defines them, under the record's identifiers, its app and its derived hid, which the
 * schema never generates. No field of the record that travels points at content of one instance.
 */

describe("AppSchema Tests", () => {

    const test = new TestSetup();
    let schema: AppSchema;

    beforeAll(async () => {
        await test.beforeAll();
        schema = new AppSchema();
    });

    beforeEach(async () => {
        await test.beforeEach();
    });

    afterEach(async () => {
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });


    it("should build valid data", async () => {
        const values: IApp = {
            _hid: "App.5e464570b8bb5fe826741c97",
            label: "Test",
            name: "test",
            type: "app",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            host: 'http://127.0.0.1:9000/',
            port: 3000,
            version: '1.0',
        };

        const data = schema.build(values);
        expect(data).toBeInstanceOf(App);
        expect(data.cloneValues()).toMatchObject({
            ...values,
            _hid: "App.5e464570b8bb5fe826741c97",
        });
    });


    it("should round-trip the core-managed container ledger fields", async () => {
        const values: IApp = {
            _hid: "App.5e464570b8bb5fe826741c98",
            label: "Managed",
            name: "managed",
            type: "app",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            host: "managed-herp-app",
            port: 6100,
            version: "1.0",
            managed: true,
            image: "ghcr.io/acme/managed:1.0.0",
            pullSource: "ghcr.io",
            containerId: "abc123",
            containerStatus: "running",
        };

        const data = schema.build(values);
        expect(data).toBeInstanceOf(App);
        expect(data.cloneValues()).toMatchObject(values);
        expect(data.managed).toBe(true);
        expect(data.containerId).toBe("abc123");
    });

    it("defaults managed to false for a self-registered app", async () => {
        const values: IApp = {
            _hid: "App.5e464570b8bb5fe826741c99",
            label: "External",
            name: "external",
            type: "app",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            host: "http://127.0.0.1:9000/",
            port: 3000,
            version: "1.0",
        };

        const data = schema.build(values);
        expect(data.managed).toBe(false);
        expect(data.containerId).toBeUndefined();
    });

    it("keeps the icon an asset hid, and takes an emptied one as none", async () => {
        const values: IApp = {
            _hid: "App.5e464570b8bb5fe826741c9a",
            label: "Iconed",
            name: "iconed",
            type: "app",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            host: "http://127.0.0.1:9000/",
            port: 3000,
            version: "1.0",
            icon: "Content__system__assets.6a77a8c657b716282a5cba01",
        };

        // The stored value stays the plain hid a yml holds and the web builds a preview url from —
        // typing the field as an asset buys the validation, not a different shape on disk.
        expect(schema.build(values).cloneValues().icon).toBe("Content__system__assets.6a77a8c657b716282a5cba01");

        // A version that ships no icon clears the key; an empty value must not fail the load of a
        // record written before this field was typed.
        expect(schema.build({ ...values, icon: "" }).cloneValues().icon).toBeUndefined();
    });

    // The grant is the operator's answer to the manifest's ask — a record without it, every
    // record written before it existed included, still builds.
    it("keeps the operator's grant to act as the user, and builds without it", async () => {
        const values: IApp = {
            _hid: "App.5e464570b8bb5fe826741c9b",
            label: "Acting",
            name: "acting",
            type: "app",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            host: "http://127.0.0.1:9000/",
            port: 3000,
            version: "1.0",
            installed: true,
            actAsUser: true,
        };

        expect(schema.fields.actAsUser?.optional).toBe(true);
        expect(schema.build(values).cloneValues().actAsUser).toBe(true);
        const { actAsUser: _granted, ...withoutGrant } = values;
        expect(schema.build(withoutGrant).cloneValues().actAsUser).toBeUndefined();
        expect(() => schema.build({ ...values, actAsUser: "yes" } as unknown as IApp)).toThrow();
    });

    it("keeps the granted public api prefix as an optional field", () => {
        const schema = new AppSchema();
        const values: IApp = {
            _hid: "App.6af31a73a74da51491c8f143",
            label: "Gateway",
            name: "gateway",
            type: "app",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            host: "http://127.0.0.1:9000/",
            port: 3000,
            version: "1.0",
            installed: true,
            publicApiPrefix: "shop",
        };

        expect(schema.fields.publicApiPrefix?.optional).toBe(true);
        expect(schema.build(values).cloneValues().publicApiPrefix).toBe("shop");
    });

    // Whether the consented package ships features. A record without it, every record written before
    // it existed included, still builds, and counts as a package without features.
    it("keeps whether the consented package ships features as an optional field", () => {
        const values: IApp = {
            _hid: "App.6b10b5ae814251b424e30682",
            label: "Featured",
            name: "featured",
            type: "app",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            host: "http://127.0.0.1:9000/",
            port: 3000,
            version: "1.0",
            installed: true,
            hasFeatures: true,
        };

        expect(schema.fields.hasFeatures?.optional).toBe(true);
        expect(schema.build(values).cloneValues().hasFeatures).toBe(true);
        const { hasFeatures: _hasFeatures, ...withoutFlag } = values;
        expect(schema.build(withoutFlag).cloneValues().hasFeatures).toBeUndefined();
    });

    // The order of the fields is the order of the keys in the written record. A refactor of the
    // schema must not change it.
    it("keeps its fields in a fixed order", () => {
        expect(Object.keys(schema.fields)).toEqual([
            "_hid", "type", "bundle", "name", "label", "description",
            "host", "port", "frontendURI",
            "installationChecksum", "installed", "actAsUser", "publicApiPrefix", "version", "updateChecksum", "installedVersion",
            "managed", "alias", "image", "pullSource", "configurationPath", "icon", "publishedPorts", "containerId", "containerStatus",
            "sidecars", "volumes", "hasFeatures", "sidecarsEnabled", "sidecarContainers",
            "settingsSchema", "endpoints", "blocks",
        ]);
    });

    // The record travels with the configuration tree to other instances. Content lives in the
    // database of one instance, so a hid of it means nothing on the next one. A field that holds
    // such a hid must be a field of the instance.
    it("keeps every field that points at content out of the record that travels", () => {
        const pointsAtContent = (definition: unknown): boolean => {
            if (Array.isArray(definition)) {
                return definition.some(pointsAtContent);
            }
            if (!definition || typeof definition !== "object") {
                return false;
            }
            const entry = definition as { fieldType?: unknown; reference?: { type?: unknown } };
            if (entry.fieldType === "asset") {
                return true;
            }
            if (entry.fieldType === "reference" && String(entry.reference?.type ?? "").startsWith("Content")) {
                return true;
            }
            return Object.values(definition).some(pointsAtContent);
        };
        const instanceFields = new Set<string>(APP_INSTANCE_FIELDS);

        const travelling = Object.keys(schema.fields)
            .filter((name) => !instanceFields.has(name))
            .filter((name) => pointsAtContent(schema.fields[name].getDefinition()));

        expect(travelling).toEqual([]);
    });

    it("should not build invalid data", async () => {
        // @ts-expect-error
        const values: IApp = {text2: "Test Text"};
        expect(() => {
            schema.build(values);
        }).toThrow();
    });

    describe("palette entries", () => {
        const base: IApp = {
            _hid: "App.5e464570b8bb5fe826741c99",
            label: "Helper",
            name: "helper",
            type: "app",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            host: "helper",
            port: 6100,
            version: "1.0.0",
        };

        it("keeps a palette entry endpoint next to a node", () => {
            const endpoints: IApp["endpoints"] = [
                { node: { path: "/nodes/calculate" } },
                { paletteEntry: { name: "ask", label: "Ask the helper", description: "Answers", icon: "help", entry: "widgets/palette.js", export: "Panel" } },
            ];

            const built = schema.build({ ...base, endpoints });

            expect(built.endpoints?.[1]).toEqual({
                paletteEntry: { name: "ask", label: "Ask the helper", description: "Answers", icon: "help", entry: "widgets/palette.js", export: "Panel" },
            });
        });

        // The entry becomes the tail of /apps/<safeName>/ui/<entry>, like the bundle of an app widget.
        it.each([
            "/widgets/palette.js", "../core.js", "widgets/../../x.js", "https://example.com/x.js",
            "%2e%2e/%2e%2e/other/ui/x.js", "widgets/palette.js?v=0", "widgets/palette.js#top", "./palette.js", "widgets//palette.js", "widgets/my palette.js",
        ])("refuses the entry %s, which leaves the app's UI root", (entry) => {
            const endpoints: IApp["endpoints"] = [{ paletteEntry: { name: "ask", label: "Ask", entry } }];

            expect(() => schema.build({ ...base, endpoints })).toThrow("must be a relative path inside the app's UI root");
        });

        it("refuses two palette entries with the same name", () => {
            const endpoints: IApp["endpoints"] = [
                { paletteEntry: { name: "ask", label: "Ask", entry: "widgets/a.js" } },
                { paletteEntry: { name: "ask", label: "Ask again", entry: "widgets/b.js" } },
            ];

            expect(() => schema.build({ ...base, endpoints })).toThrow('The palette entry "ask" is declared twice');
        });

        it("keeps the command of a palette entry", () => {
            const endpoints: IApp["endpoints"] = [{ paletteEntry: { name: "ask", label: "Ask", entry: "widgets/a.js", command: "ask" } }];

            expect(schema.build({ ...base, endpoints }).endpoints?.[0]).toEqual({ paletteEntry: { name: "ask", label: "Ask", entry: "widgets/a.js", command: "ask" } });
        });

        it.each(["Ask", "/ask", "ask me", "2ask", "x".repeat(25)])("refuses the command %s, which is no short lowercase word", (command) => {
            const endpoints: IApp["endpoints"] = [{ paletteEntry: { name: "ask", label: "Ask", entry: "widgets/a.js", command } }];

            expect(() => schema.build({ ...base, endpoints })).toThrow(`Palette entry "ask": the command "${command}" must be a short lowercase word`);
        });

        it("keeps the weight of a palette entry", () => {
            const endpoints: IApp["endpoints"] = [{ paletteEntry: { name: "note", label: "Note", entry: "widgets/a.js", weight: 250 } }];

            expect(schema.build({ ...base, endpoints }).endpoints?.[0]).toEqual({ paletteEntry: { name: "note", label: "Note", entry: "widgets/a.js", weight: 250 } });
        });

        it.each([-1, 801, 2.5])("refuses the weight %s, which is no whole number from 0 to 800", (weight) => {
            const endpoints: IApp["endpoints"] = [{ paletteEntry: { name: "note", label: "Note", entry: "widgets/a.js", weight } }];

            expect(() => schema.build({ ...base, endpoints })).toThrow(`Palette entry "note": the weight ${weight} must be a whole number from 0 to 800`);
        });

        it("refuses two palette entries of one app with the same command", () => {
            const endpoints: IApp["endpoints"] = [
                { paletteEntry: { name: "ask", label: "Ask", entry: "widgets/a.js", command: "ask" } },
                { paletteEntry: { name: "other", label: "Other", entry: "widgets/b.js", command: "ask" } },
            ];

            expect(() => schema.build({ ...base, endpoints })).toThrow('The palette command "ask" is used twice');
        });
    });

});


describe("AppInstanceSchema", () => {

    /** A field definition without the hids an inline field (and each of its sub-fields) gets anew per schema instance. */
    function withoutHids(definition: unknown): unknown {
        if (Array.isArray(definition)) {
            return definition.map(withoutHids);
        }
        if (definition && typeof definition === "object") {
            return Object.fromEntries(Object.entries(definition).filter(([key]) => key !== "_hid").map(([key, value]) => [key, withoutHids(value)]));
        }
        return definition;
    }

    const test = new TestSetup();
    const record: IApp = {
        _hid: "App.6ae0c02db369e2a6951eec0b",
        label: "Managed",
        name: "managed.herp.app",
        type: "app",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        host: "managed-herp-app",
        port: 6100,
        version: "1.0",
        managed: true,
        alias: "managed-herp-app",
        image: "registry.example.com/managed:1.0",
        containerId: "c1",
        containerStatus: "running",
        publishedPorts: [{ container: 8080, host: 18080 }],
    };

    beforeAll(async () => {
        await test.beforeAll();
    });

    afterAll(async () => {
        await test.afterAll();
    });


    it("takes the installation fields over from AppSchema, under the identifiers, the app and the hid", () => {
        const schema = new AppInstanceSchema();
        const appSchema = new AppSchema();

        expect(schema.name).toBe("AppInstance");
        expect(Object.keys(schema.fields)).toEqual(["_hid", "type", "bundle", "name", "app", ...APP_INSTANCE_FIELDS, "deleted"]);
        for (const key of APP_INSTANCE_FIELDS) {
            expect([key, withoutHids(schema.fields[key].getDefinition())]).toEqual([key, withoutHids(appSchema.fields[key].getDefinition())]);
        }
        expect(schema.fields.app.getDefinition()).toMatchObject({ fieldType: "reference", reference: { type: "App" } });
        expect(schema.fields._hid.optional).toBe(true);
    });

    it("builds the instance a split writes, exactly", () => {
        const { instance } = splitAppRecord(record);
        const built = new AppInstanceSchema().build(instance);

        expect(built).toBeInstanceOf(AppInstance);
        expect(built.values).toStrictEqual(instance);
        expect(built.values._hid).toBe("AppInstance.676f6129a621895a03d3ae33");
    });

    it("never generates a hid, and needs its app", () => {
        const { _hid, ...withoutHid } = splitAppRecord(record).instance;
        expect(_hid).toBeDefined();
        expect(new AppInstanceSchema().build(withoutHid).values._hid).toBeUndefined();

        const { app, ...withoutApp } = withoutHid;
        expect(app).toBe(record._hid);
        expect(() => new AppInstanceSchema().build(withoutApp)).toThrow();
    });
});
