import TestSetup from "../../../test/TestSetup.js";
import Persona, { type IPersona } from "./Persona.js";
import PersonaSchema from "./PersonaSchema.js";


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
        expect(data.getValuesSave()).toMatchObject({
            ...values,
            _hid: "Persona.5e464570b8bb5fe826741c97",
        });
    });


    it("should not build invalid data", async () => {
        // @ts-expect-error
        const values: IPersona = {text2: "Test Text"};
        expect(() => {
            schema.build(values);
        }).toThrow();
    });

});
