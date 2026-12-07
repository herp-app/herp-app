import TestSetup from "../../../test/TestSetup.js";
import { expectFeatureKeyField, minimalDocumentOf } from "../../../test/configTypes/featureKeyField.js";
import Menu, { type IMenu } from "./Menu.js";
import MenuSchema from "./MenuSchema.js";

/**
 * @file Tests of the menu schema: valid and invalid menus, and the key `feature`, which the schema
 * knows as the protected system field right after `bundle`.
 */

describe("MenuSchema Tests", () => {

    const test = new TestSetup();

    let schema: MenuSchema;

    beforeAll(async () => {
        await test.beforeAll();
        schema = new MenuSchema();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    it("should build valid data", async () => {
        const values: IMenu = {
            _hid: "Menu.5e464570b8bb5fe826741c97",
            label: "Test",
            name: "test",
            type: "menu",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            action: {
                link: "Entity.5e464570b8bb5fe826741c97",
            }
        };

        const data = schema.build(values);
        expect(data).toBeInstanceOf(Menu);
        expect(data.cloneValues()).toMatchObject({
            ...values,
            _hid: "Menu.5e464570b8bb5fe826741c97",
        });
    });


    it("should not build invalid data", async () => {
        // @ts-expect-error
        const values: IMenu = {text2: "Test Text"};
        expect(() => {
            schema.build(values);
        }).toThrow();
    });

    it("holds the key feature as the protected system field right after bundle", () => {
        expectFeatureKeyField(new MenuSchema(), minimalDocumentOf("menu"));
    });

});
