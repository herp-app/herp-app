import { jest } from '@jest/globals';
import ConfigurationDAO from "../configurations/ConfigurationDAO.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import Persona, { type IPersona } from "./Persona.js";
import PersonaService from "./PersonaService.js";
import _ from 'lodash';
import TestSetup from "../../../test/TestSetup.js";
import BundleService from "../bundles/BundleService.js";
import MigrationService from "../migrations/MigrationService.js";
import { personaParamsWithDescription } from "../../../test/configTypes/legacyDesignerParams.js";

/**
 * @file Unit tests of PersonaService: loading, creating and updating personas (each pointing at a
 * primary menu), and the `ensurePersona` params of a create and an update, built through the
 * registered Persona descriptor (ConfigTypeRegistry.toParams). The params must equal
 * personaParamsWithDescription, key order included, with the description right after the label.
 * The description is checked as set, as changed, as stored when an update does not send it, as an
 * empty text when one is sent, and as null when a designer clears it to null. For that clear the
 * build drops the null, and the description the persona held before travels as null. The writer
 * deletes the key for an empty text and for null. A second clear sends none, because the persona
 * holds none any more.
 */

// @ts-ignore
PersonaService.getInstance = jest.fn().mockImplementation(() => { return new PersonaService(); });

// @ts-ignore
BundleService.getInstance = jest.fn().mockImplementation(() => ({
    getBundleById: jest.fn().mockReturnValue({ name: "myBundle" }),
    init: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
}));

/** MigrationService's one stand-in: the operations of every save are read back from its calls. */
const createAndApplyMigration = jest.fn<MigrationService["createAndApplyMigration"]>().mockResolvedValue(null);

// @ts-ignore
MigrationService.getInstance = jest.fn().mockImplementation(() => ({ createAndApplyMigration }));

describe("Persona App Tests", () => {

    const test = new TestSetup();

    const personas: Array<IPersona> = [
        {
            _hid: "Persona.5e464570b8bb5fe826741c97",
            label: "Persona Foo",
            name: "foo",
            type: "persona",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            icon: "home",
            color: "primary",
            primaryMenu: "Menu.5e464570b8bb5fe826741c97",
        },
        {
            _hid: "Persona.5e46457051e6aab371ec6667",
            label: "Test2",
            name: "test2",
            type: "persona",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            icon: "home",
            color: "primary",
            primaryMenu: "Menu.5e464570b8bb5fe826741c97",
        },
    ];

    const configurationServiceMock = jest.spyOn(ConfigurationService.getInstance(), "getConfigurationsByType");
    // Disable system configurations for this tests
    const systemConfigurationServiceMock = jest.spyOn(SystemConfigurationService.getInstance(), "getConfigurationsByType");
    const configurationDAOMock = jest.spyOn(ConfigurationDAO.getInstance(), "set"); 

    beforeAll(async () => {
        await test.beforeAll();
    });

    beforeEach(async () => {
        systemConfigurationServiceMock.mockImplementation(() => ([]));
        configurationServiceMock.mockImplementation(async () => personas);
        configurationDAOMock.mockImplementation(async item => {});
        await test.beforeEach();
    });

    afterEach(async () => {
        systemConfigurationServiceMock.mockClear();
        configurationServiceMock.mockClear();
        configurationDAOMock.mockClear();
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    it('smoke test', () => {
        expect(PersonaService.getInstance()).toBeInstanceOf(PersonaService);
    });

    it("should load all personas", async () => {
        const personaService = PersonaService.getInstance();
        await personaService.init();

        expect(personaService.getPersonas()).toHaveLength(2);
        expect(personaService.getPersonas().data[0]).toBeInstanceOf(Persona);
        expect(personaService.getPersonas().data[0].name).toEqual(personas[0].name);
    });

    it("should load all personas and save personas without _hid", async () => {

        let myPersonas = _.cloneDeep(personas);
        delete myPersonas[0]._hid;
        delete myPersonas[1]._hid;

        configurationServiceMock.mockImplementationOnce(async () => (myPersonas));
        const personaService = PersonaService.getInstance();
        await personaService.init();

        expect(personaService.getPersonas()).toHaveLength(2);
        expect(personaService.getPersonas().data[0]).toBeInstanceOf(Persona);
        expect(personaService.getPersonas().data[0].label).toEqual("Persona Foo");
        expect(configurationDAOMock).toHaveBeenCalledTimes(2);
    });


    it("should update a persona duplicate", async () => {
        configurationServiceMock.mockImplementationOnce(async () => ([
            personas[0],
            {
                ...personas[0],
                label: "Persona Foobar",
                tooltip: "Have a drink at foo bar",
            }
        ]));
        const personaService = PersonaService.getInstance();
        await personaService.init();

        expect(personaService.getPersonas()).toHaveLength(1);
        expect(personaService.getPersonas().data[0].label).toEqual("Persona Foobar");
    });



    it("should return all personas", async () => {
        const personaService = PersonaService.getInstance();
        await personaService.init();

        expect(personaService.getPersonas()).toHaveLength(2);
    });


    it("should return a specific persona", async () => {
        const personaService = PersonaService.getInstance();
        await personaService.init();
        const persona = personaService.getPersonaById("Persona.5e464570b8bb5fe826741c97");
        expect(persona.name).toBe("foo");
    });

    it("should return undefined of a not existing specific persona", async () => {
        const personaService = PersonaService.getInstance();
        await personaService.init();
        const persona = personaService.getPersonaById("BaseCollection.5e464570b8bb5fe826741c97");
        expect(persona).toBeUndefined();
    });



    it("should create a persona", async () => {
        const personaService = PersonaService.getInstance();
        await personaService.init();

        const newPersona = await personaService.createPersona({
            label: "Foo2",
            name: "foo2",
            type: "persona",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            icon: "home",
            color: "primary",
            primaryMenu: "Menu.5e464570b8bb5fe826741c97",
        });

        expect(newPersona.name).toBe("foo2");
        expect(newPersona).toHaveProperty("_hid");
        expect(personaService.getPersonas()).toHaveLength(3);
        expect(personaService.getPersonas().data[2].label).toEqual("Foo2");
    });

    it("should not create an existing persona", async () => {
        const personaService = PersonaService.getInstance();
        await personaService.init();

        expect.assertions(1);

        try {
            await personaService.createPersona({
                label: "Foo",
                name: "foo",
                type: "persona",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                icon: "home",
                color: "primary",
                primaryMenu: "Menu.5e464570b8bb5fe826741c97",
            });
        } catch (e) {
            expect(e instanceof Error).toBeTruthy();
        }
    });



    it("should update a persona", async () => {
        const personaService = PersonaService.getInstance();
        await personaService.init();

        const newPersona = await personaService.updatePersona(
            "Persona.5e46457051e6aab371ec6667", 
            {
                label: "BarBar",
                name: "personaBar",
                type: "persona",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                icon: "home",
                color: "primary",
                primaryMenu: "Menu.5e464570b8bb5fe826741c97",
            }
        );

        expect(newPersona.label).toBe("BarBar");
        expect(newPersona).toHaveProperty("_hid");
        expect(personaService.getPersonas()).toHaveLength(2);
        expect(personaService.getPersonas().data[1].label).toEqual("BarBar");
    });

    // The params of the one operation the last save handed MigrationService.
    const lastParams = () => {
        const calls = createAndApplyMigration.mock.calls;
        return calls[calls.length - 1][3][0].params;
    };

    it("a create and an update send the migration the expected params with the description, in the expected key order", async () => {
        const personaService = PersonaService.getInstance();
        await personaService.init();

        const created = await personaService.createPersona({
            _hid: "Persona.5e46457051e6aab371ec6699",
            label: "Shipper",
            name: "shipper",
            type: "persona",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            icon: "local_shipping",
            color: "primary",
            primaryMenu: "Menu.5e464570b8bb5fe826741c97",
            weight: 3,
        });
        const createParams = lastParams();
        expect(Object.entries(createParams)).toEqual(Object.entries(personaParamsWithDescription(created.values, "myBundle")));
        expect(createParams).toStrictEqual(personaParamsWithDescription(created.values, "myBundle"));
        expect(createParams).toMatchObject({
            _hid: "Persona.5e46457051e6aab371ec6699", bundle: "myBundle", bundleHid: "Bundle.60225c7f7b6d3248e45a5f00",
            primaryMenu: "Menu.5e464570b8bb5fe826741c97", weight: 3,
        });

        const updated = await personaService.updatePersona("Persona.5e46457051e6aab371ec6699", {
            label: "Shipping",
            name: "shipper",
            type: "persona",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            icon: "local_shipping",
            color: undefined,
            primaryMenu: undefined,
        });
        const updateParams = lastParams();
        expect(Object.entries(updateParams)).toEqual(Object.entries(personaParamsWithDescription(updated.values, "myBundle")));
        expect(updateParams).toStrictEqual(personaParamsWithDescription(updated.values, "myBundle"));
        expect(updateParams).toMatchObject({ _hid: "Persona.5e46457051e6aab371ec6699", label: "Shipping" });
    });

    it("a designer's description reaches the params: set on a create, changed on an update, as stored when an update does not send it, as null when it clears it to null", async () => {
        const personaService = PersonaService.getInstance();
        await personaService.init();
        const persona: IPersona = {
            label: "Shipper",
            name: "shipper",
            type: "persona",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            icon: "local_shipping",
            color: "primary",
            primaryMenu: "Menu.5e464570b8bb5fe826741c97",
        };

        const created = await personaService.createPersona({ ...persona, description: "Ships parcels" });
        expect(lastParams().description).toEqual("Ships parcels");

        await personaService.updatePersona(created._hid.toString(), { ...persona, description: "Ships and tracks parcels" });
        expect(lastParams().description).toEqual("Ships and tracks parcels");

        await personaService.updatePersona(created._hid.toString(), persona);
        expect(lastParams().description).toEqual("Ships and tracks parcels");

        await personaService.updatePersona(created._hid.toString(), { ...persona, description: "" });
        expect(lastParams().description).toEqual("");

        // What a designer's clear sends: the build drops the null, and the description the persona held
        // before travels as null, so the yml loses its text as the persona did.
        await personaService.updatePersona(created._hid.toString(), { ...persona, description: "Ships and tracks parcels" });
        await personaService.updatePersona(created._hid.toString(), { ...persona, description: null });
        expect(lastParams().description).toBeNull();
        expect(personaService.getPersonaById(created._hid.toString()).values.description).toBeUndefined();

        // Cleared once, the same save again holds no description to clear.
        await personaService.updatePersona(created._hid.toString(), { ...persona, description: null });
        expect(lastParams().description).toBeUndefined();
    });

    it("should not update a not existing persona", async () => {
        const personaService = PersonaService.getInstance();
        await personaService.init();

        expect.assertions(1);

        try {
            await personaService.updatePersona(
                "Persona.5e46457051e6aab371ec6688",
                {
                    label: "Foo",
                    name: "personaFoo",
                    type: "persona",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    icon: "home",
                    color: "primary",
                    primaryMenu: "Menu.5e464570b8bb5fe826741c97",
                }
            );
        } catch (e) {
            expect(e instanceof Error).toBeTruthy();
        }
    });
    
    
});