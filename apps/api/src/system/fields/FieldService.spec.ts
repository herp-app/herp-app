import { jest } from '@jest/globals';
import ConfigurationDAO from "../configurations/ConfigurationDAO.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import Field, { type IField } from "./Field.js";
import FieldService from "./FieldService.js";
import BundleService from "../bundles/BundleService.js";
import MigrationService from "../migrations/MigrationService.js";
import _ from 'lodash';

/**
 * @file Unit tests of FieldService: loading, creating and updating field configurations. An update
 * keeps the context pills of a field's prefix and suffix as written.
 */

// @ts-ignore
FieldService.getInstance = jest.fn().mockImplementation(() => { return new FieldService(); });

// @ts-ignore
BundleService.getInstance = jest.fn().mockImplementation(() => ({
    getBundleById: jest.fn().mockReturnValue({ name: "myField" }),
}));

// @ts-ignore
MigrationService.getInstance = jest.fn().mockImplementation(() => ({
    createAndApplyMigration: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
}));

describe("Field App Tests", () => {

    const fields: Array<IField> = [
        {
            _hid: "Field__string.5e464570b8bb5fe826741c97",
            type: "field",
            fieldType: "string",
            name: "foo",
            label: "Field Foo",
            bundle: "myField",
        },
        {
            _hid: "Field__boolean.5e46457051e6aab371ec6667",
            type: "field",
            fieldType: "boolean",
            name: "bar",
            label: "Field Bar",
            bundle: "myField",
        },
    ];

    const configurationServiceMock = jest.spyOn(ConfigurationService.getInstance(), "getConfigurationsByType");
    // Disable system configurations for this tests
    const systemConfigurationServiceMock = jest.spyOn(SystemConfigurationService.getInstance(), "getConfigurationsByType");
    const configurationDAOMock = jest.spyOn(ConfigurationDAO.getInstance(), "set"); 

    beforeEach(() => {
        systemConfigurationServiceMock.mockImplementation(() => ([]));
        configurationServiceMock.mockImplementation(async () => (fields));
        configurationDAOMock.mockImplementation(async item => {});
    });

    afterEach(() => {
        systemConfigurationServiceMock.mockClear();
        configurationServiceMock.mockClear();
        configurationDAOMock.mockClear();
    });

    it('smoke test', () => {
        expect(FieldService.getInstance()).toBeInstanceOf(FieldService);
    });

    it("should load all fields", async () => {
        const fieldService = FieldService.getInstance();
        await fieldService.init();

        expect(fieldService.getFields().data).toHaveLength(2);
        expect(fieldService.getFields().data[0]).toBeInstanceOf(Field);
        expect(fieldService.getFields().data[0].name).toEqual(fields[0].name);
    });

    it("should load all fields and save fields without _hid", async () => {

        let myFields = _.cloneDeep(fields);
        delete myFields[0]._hid;
        delete myFields[1]._hid;

        configurationServiceMock.mockImplementationOnce(async () => (myFields));
        const fieldService = FieldService.getInstance();
        await fieldService.init();

        expect(fieldService.getFields().data).toHaveLength(2);
        expect(fieldService.getFields().data[0]).toBeInstanceOf(Field);
        expect(fieldService.getFields().data[0].label).toEqual("Field Foo");
        expect(configurationDAOMock).toHaveBeenCalledTimes(2);
    });


    it("should update a field duplicate", async () => {
        configurationServiceMock.mockImplementationOnce(async () => ([
            fields[0],
            {
                ...fields[0],
                label: "Field Foobar",
                description: "Have a drink at foo bar",
            }
        ]));
        const fieldService = FieldService.getInstance();
        await fieldService.init();

        expect(fieldService.getFields().data).toHaveLength(1);
        expect(fieldService.getFields().data[0].label).toEqual("Field Foobar");
        expect(fieldService.getFields().data[0].description).toEqual("Have a drink at foo bar");
    });



    it("should return all fields", async () => {
        const fieldService = FieldService.getInstance();
        await fieldService.init();

        expect(fieldService.getFields()).toHaveLength(2);
    });


    it("should return a specific field", async () => {
        const fieldService = FieldService.getInstance();
        await fieldService.init();
        const field = fieldService.getFieldById("Field__string.5e464570b8bb5fe826741c97");
        expect(field.name).toBe("foo");
    });

    it("should return undefined of a not existing specific field", async () => {
        const fieldService = FieldService.getInstance();
        await fieldService.init();
        const field = fieldService.getFieldById("BaseCollection.5e464570b8bb5fe826741c97");
        expect(field).toBeUndefined();
    });



    it("should create a field", async () => {
        const fieldService = FieldService.getInstance();
        await fieldService.init();

        const newField = await fieldService.createField({
            label: "Foo2",
            name: "foo2",
            bundle: "myField",
            type: "field",
            fieldType: "string"
        });

        expect(newField.name).toBe("foo2");
        expect(newField).toHaveProperty("_hid");
        expect(fieldService.getFields().length).toBe(3);
        expect(fieldService.getFields().data[2].label).toEqual("Foo2");
    });

    it("should not create an existing field", async () => {
        const fieldService = FieldService.getInstance();
        await fieldService.init();

        expect.assertions(1);

        try {
            await fieldService.createField({
                label: "Foo",
                name: "foo",
                type: "field",
                bundle: "myField",
                fieldType: "string",
            });
        } catch (e) {
            expect(e instanceof Error).toBeTruthy();
        }
    });



    it("should update a field", async () => {
        const fieldService = FieldService.getInstance();
        await fieldService.init();

        const newField = await fieldService.updateField(
            "Field__boolean.5e46457051e6aab371ec6667", 
            {
                label: "BarBar",
                name: "fieldBar",
                type: "field",
                bundle: "myField",
                fieldType: "boolean",
            }
        );

        expect(newField.label).toBe("BarBar");
        expect(newField).toHaveProperty("_hid");
        expect(fieldService.getFields().data).toHaveLength(2);
        expect(fieldService.getFields().data[1].label).toEqual("BarBar");
    });

    it("keeps a context pill in prefix and suffix through an update of the field", async () => {
        const pill = "{{context(contentValues:/article/code;defaultValue:)}}";
        const fieldService = FieldService.getInstance();
        await fieldService.init();

        await fieldService.updateField("Field__string.5e464570b8bb5fe826741c97", {
            ...fields[0],
            options: { prefix: pill, suffix: "{{context(currentUser:/currentUser;defaultValue:)}}" },
        });
        const updated = await fieldService.updateField("Field__string.5e464570b8bb5fe826741c97", {
            ...fields[0],
            label: "Foo renamed",
        });

        expect(updated.label).toBe("Foo renamed");
        expect(updated.options?.prefix).toBe(pill);
        expect(updated.options?.suffix).toBe("{{context(currentUser:/currentUser;defaultValue:)}}");
    });

    it("should not update a not existing field", async () => {
        const fieldService = FieldService.getInstance();
        await fieldService.init();

        expect.assertions(1);

        try {
            await fieldService.updateField(
                "Field.5e46457051e6aab371ec6688",
                {
                    label: "Foo",
                    name: "fieldFoo",
                    type: "field",
                    bundle: "myField",
                    fieldType: "string",
                }
            );
        } catch (e) {
            expect(e instanceof Error).toBeTruthy();
        }
    });
    
    
});