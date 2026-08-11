import TestSetup from "../../../test/TestSetup.js";
import Microservice, { type IMicroservice } from "./Microservice.js";
import MicroserviceSchema from "./MicroserviceSchema.js";



describe("MicroserviceSchema Tests", () => {

    const test = new TestSetup();
    let schema: MicroserviceSchema;

    beforeAll(async () => {
        await test.beforeAll();
        schema = new MicroserviceSchema();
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
        const values: IMicroservice = {
            _hid: "Microservice.5e464570b8bb5fe826741c97",
            label: "Test",
            name: "test",
            type: "microservice",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            host: 'http://127.0.0.1:9000/',
            port: 3000,
            version: '1.0',
        };

        const data = schema.build(values);
        expect(data).toBeInstanceOf(Microservice);
        expect(data.cloneValues()).toMatchObject({
            ...values,
            _hid: "Microservice.5e464570b8bb5fe826741c97",
        });
    });


    it("should round-trip the core-managed container ledger fields", async () => {
        const values: IMicroservice = {
            _hid: "Microservice.5e464570b8bb5fe826741c98",
            label: "Managed",
            name: "managed",
            type: "microservice",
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
        expect(data).toBeInstanceOf(Microservice);
        expect(data.cloneValues()).toMatchObject(values);
        expect(data.managed).toBe(true);
        expect(data.containerId).toBe("abc123");
    });

    it("defaults managed to false for a self-registered service", async () => {
        const values: IMicroservice = {
            _hid: "Microservice.5e464570b8bb5fe826741c99",
            label: "External",
            name: "external",
            type: "microservice",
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
        const values: IMicroservice = {
            _hid: "Microservice.5e464570b8bb5fe826741c9a",
            label: "Iconed",
            name: "iconed",
            type: "microservice",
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

    it("should not build invalid data", async () => {
        // @ts-expect-error
        const values: IMicroservice = {text2: "Test Text"};
        expect(() => {
            schema.build(values);
        }).toThrow();
    });

});
