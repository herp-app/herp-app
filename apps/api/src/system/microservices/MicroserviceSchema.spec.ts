import TestSetup from "../../../test/TestSetup.js";
import Microservice, { IMicroservice } from "./Microservice.js";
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
            version: '1.0',
            endpoints: [
                {
                    path: "/home",
                }
            ]
        };

        const data = schema.build(values);
        expect(data).toBeInstanceOf(Microservice);
        expect(data.getValuesSave()).toMatchObject({
            ...values,
            _hid: "Microservice.5e464570b8bb5fe826741c97",
        });
    });


    it("should not build invalid data", async () => {
        // @ts-expect-error
        const values: IMicroservice = {text2: "Test Text"};
        expect(() => {
            schema.build(values);
        }).toThrowError();
    });

});
