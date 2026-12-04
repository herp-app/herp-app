import TestSetup from "../../../test/TestSetup.js";
import { expectFeatureKeyField, minimalDocumentOf } from "../../../test/configTypes/featureKeyField.js";
import Persona, { type IPersona } from "./Persona.js";
import PersonaSchema from "./PersonaSchema.js";


/**
 * @file Tests of the persona schema: valid and invalid personas, the persona colour, which is
 * checked as a colour (`isColorValue`), with an older MUI colour name turned into its herp-ui
 * colour, and the key `feature`, which the schema knows as the protected system field right after
 * `bundle`.
 */

const validPersona = (): IPersona => ({
    _hid: "Persona.5e464570b8bb5fe826741c97",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    label: "Test",
    name: "test",
    type: "persona",
    icon: "asdf",
    color: "green",
    primaryMenu: "Menu.6391d8a09796a409deff7a22",
});

describe("PersonaSchema Tests", () => {

    const test = new TestSetup();

    let schema: PersonaSchema;

    beforeAll(async () => {
        await test.beforeAll();
        schema = new PersonaSchema();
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
        const values: IPersona = {
            _hid: "Persona.5e464570b8bb5fe826741c97",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "Test",
            name: "test",
            type: "persona",
            icon: "asdf",
            color: "green",
            primaryMenu: "Menu.6391d8a09796a409deff7a22",
        };

        const data = schema.build(values);
        expect(data).toBeInstanceOf(Persona);
        expect(data.cloneValues()).toMatchObject({
            ...values,
            _hid: "Persona.5e464570b8bb5fe826741c97",
        });
    });


    it("turns an older MUI colour name into its herp-ui colour", async () => {
        const data = schema.build({ ...validPersona(), color: "deepOrange" });
        expect(data.cloneValues().color).toBe("red");
    });

    it("refuses a colour that is no colour", async () => {
        for (const color of ["crimson", "#000;}body{display:none"]) {
            expect(() => schema.build({ ...validPersona(), color })).toThrow();
        }
    });

    it("should not build invalid data", async () => {
        // @ts-expect-error
        const values: IPersona = {text2: "Test Text"};
        expect(() => {
            schema.build(values);
        }).toThrow();
    });

    it("holds the key feature as the protected system field right after bundle", () => {
        expectFeatureKeyField(new PersonaSchema(), minimalDocumentOf("persona"));
    });

});
