import ContentGenerator from "../../../test/ContentGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import HerpId from "../utils/idProvider/IdProvider.js";
import Context from "./Context.js";
import type { IContext } from "./Context.js";
import ContextSchema from "./ContextSchema.js";


describe("ContextSchema Tests", () => {

    const test = new TestSetup();
    let schema: ContextSchema;

    beforeAll(async () => {
        await test.beforeAll();
        schema = new ContextSchema();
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
        const owner = await test.createUser(ContentGenerator.users.user());
        const values: IContext = {
            _hid: new HerpId("Context").toString(),
            owner: (owner as unknown as IContext["owner"]),
            data: {

            },
            createdAt: new Date(),
            updatedAt: new Date(),
            createdBy:  (owner as unknown as IContext["owner"]),
            updatedBy:  (owner as unknown as IContext["owner"]),
        };

        const data = schema.build(values);
        expect(data).toBeInstanceOf(Context);
        expect(data.values.owner).toEqual(owner._hid.toString());
        expect(data.values.data).toEqual({});
    });


    it("should not build invalid data", async () => {
        // @ts-expect-error
        const values: IContext = {text2: "Test Text"};
        expect(() => {
            schema.build(values);
        }).toThrow();
    });

});
