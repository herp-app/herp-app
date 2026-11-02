import TestSetup from "../../../../test/TestSetup.js";
import App, { type IApp } from "./App.js";
import AppSchema from "./AppSchema.js";

/**
 * @file The app record's schema: what a record may hold and how it builds — the container ledger,
 * the icon asset, and the operator's optional grant to act as the user.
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

    it("should not build invalid data", async () => {
        // @ts-expect-error
        const values: IApp = {text2: "Test Text"};
        expect(() => {
            schema.build(values);
        }).toThrow();
    });

});
