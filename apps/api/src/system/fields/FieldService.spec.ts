import { jest } from '@jest/globals';
import type { IMigrationOperation } from "herp-types";
import ConfigurationDAO from "../configurations/ConfigurationDAO.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import Field, { type IField } from "./Field.js";
import FieldService from "./FieldService.js";
import BundleService from "../bundles/BundleService.js";
import MigrationService from "../migrations/MigrationService.js";
import SystemLogMessageService from "../systemLogMessages/SystemLogMessageService.js";
import _ from 'lodash';

/**
 * @file Unit tests of the field registry on mocked configuration, bundle and migration services:
 * the load of the field configurations, reading fields, and creating and updating a field. An
 * update keeps the context pills of a field's prefix and suffix as written. They also hold the key
 * `feature`, which names the feature a field belongs to: a load keeps it and writes nothing back, a
 * second definition and an update keep the stored value, no save of the service sends the key to
 * the writer, and a value that is no hid of a feature keeps the field out of the registry with a
 * line in the system log.
 */

// @ts-ignore
FieldService.getInstance = jest.fn().mockImplementation(() => { return new FieldService(); });

// @ts-ignore
BundleService.getInstance = jest.fn().mockImplementation(() => ({
    getBundleById: jest.fn().mockReturnValue({ name: "myField" }),
}));

// One mock for every MigrationService, so a test can read the migrations a save recorded.
const createAndApplyMigration = jest.fn<MigrationService["createAndApplyMigration"]>().mockResolvedValue(null);

// @ts-ignore
MigrationService.getInstance = jest.fn().mockImplementation(() => ({ createAndApplyMigration }));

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


    // A field of a bundle names the feature it belongs to in `feature`, the way it names its bundle.
    describe("the key feature", () => {
        // The hex parts come from `herp-cli hid`.
        const FEATURE = "Feature.6b0cd72a5913e07f7973878c";
        const OTHER_FEATURE = "Feature.6b0cd72a18cd11c1ec2c9f41";
        const NOTE = "Field__string.6b0cd72bdf5987edb5a6d5b9";

        /** A field of the core, as its yml holds it. */
        function coreNote(): IField {
            return { _hid: NOTE, type: "field", fieldType: "string", bundle: "myField", name: "note", label: "Note" };
        }

        /** The same field as one of a feature: its yml holds the key right after `bundle`. */
        function note(feature: unknown = FEATURE): IField {
            return { _hid: NOTE, type: "field", fieldType: "string", bundle: "myField", feature, name: "note", label: "Note" };
        }

        /** A service that loaded these field configurations. */
        async function loaded(configurations: Array<IField>): Promise<FieldService> {
            configurationServiceMock.mockImplementationOnce(async () => configurations);
            const fieldService = FieldService.getInstance();
            await fieldService.init();
            return fieldService;
        }

        /** The key of the field as the service holds it: its value, or "no key", or "not held". */
        function heldKey(fieldService: FieldService, hid: string = NOTE): unknown {
            const held = fieldService.getFieldById(hid)?.cloneValues();
            if (!held) {
                return "not held";
            }
            return "feature" in held ? held.feature : "no key";
        }

        /** The operations the saves handed to the migration service, in their order. */
        function savedOperations(): Array<IMigrationOperation> {
            return createAndApplyMigration.mock.calls.flatMap(([, , , operations]) => operations);
        }

        /** Per saved operation: its action, and whether it sends the key. */
        function sentKeys(): Array<[action: string, sendsTheKey: boolean]> {
            return savedOperations().map((operation) => [operation.action, "feature" in operation.params]);
        }

        type Sent = [title: string, document: () => IField];

        /** The field as a save or a second definition may hold it when it names no feature. */
        const WITHOUT_A_FEATURE: ReadonlyArray<Sent> = [
            ["no key", () => coreNote()],
            ["null for the key", () => note(null)],
            ["an empty text for the key", () => note("")],
        ];

        /** What a save or a second definition may hold for the key of a field of the feature. */
        const OVER_A_STORED_KEY: ReadonlyArray<Sent> = [
            ["the stored hid", () => note()],
            ...WITHOUT_A_FEATURE,
            ["the hid of another feature", () => note(OTHER_FEATURE)],
        ];

        /** What a save may hold for the key of a field that has none yet. */
        const WITHOUT_A_STORED_KEY: ReadonlyArray<Sent> = [
            ["the hid of a feature", () => note()],
            ...WITHOUT_A_FEATURE,
        ];

        it("a load holds a field of a feature with its key, and writes nothing back", async () => {
            const fieldService = await loaded([note()]);

            expect(fieldService.getFieldById(NOTE).cloneValues()).toEqual(note());
            expect(configurationDAOMock).not.toHaveBeenCalled();
        });

        it("a load gives a field of the core no key, and writes nothing back", async () => {
            const fieldService = await loaded([coreNote()]);

            expect(heldKey(fieldService)).toBe("no key");
            expect(configurationDAOMock).not.toHaveBeenCalled();
        });

        it("a load that writes a field back for another reason writes the key with it, right after bundle", async () => {
            // Without a hid: the build makes one, so the load has to write the field back.
            const { _hid, ...withoutHid } = note();
            expect(_hid).toBe(NOTE);
            await loaded([withoutHid]);

            const written = configurationDAOMock.mock.calls.map(([document]) => document);
            expect(written.map((document) => document.feature)).toEqual([FEATURE]);
            expect(written.map((document) => Object.keys(document).slice(0, 4))).toEqual([["type", "fieldType", "bundle", "feature"]]);
        });

        it.each(OVER_A_STORED_KEY)("a second definition of the same name and bundle with %s keeps the key of the first", async (_title, second) => {
            const fieldService = await loaded([note(), { ...second(), label: "Note, defined again" }]);

            const held = fieldService.getFieldById(NOTE).cloneValues();
            expect({ label: held.label, feature: held.feature }).toEqual({ label: "Note, defined again", feature: FEATURE });
            expect(fieldService.getFields().data).toHaveLength(1);
            expect(configurationDAOMock).not.toHaveBeenCalled();
        });

        it.each([["null", null], ["an empty text", ""]])("a field whose key holds %s is a field of the core: it is loaded, and the load does not write its yml back", async (_title, empty) => {
            const fieldService = await loaded([note(empty)]);

            expect(fieldService.getFieldById(NOTE)).toBeInstanceOf(Field);
            // A field holds its yml as it is, so the empty key stays. It names no feature.
            expect(fieldService.getFieldById(NOTE).cloneValues().feature).toBeFalsy();
            expect(configurationDAOMock).not.toHaveBeenCalled();
        });

        it.each([
            ["a name", "tracking"],
            ["upper-case hex", FEATURE.toUpperCase().replace("FEATURE", "Feature")],
            ["a hid of another type", FEATURE.replace("Feature", "Entity")],
        ])("a field whose key holds %s is not loaded, and the system log names it", async (_title, value) => {
            const logSpy = jest.spyOn(SystemLogMessageService.getInstance(), "log");

            const fieldService = await loaded([fields[0], note(value)]);

            expect(heldKey(fieldService)).toBe("not held");
            // The field next to it is loaded: one broken field does not stop the others.
            expect(fieldService.getFields().data.map((field) => field.name)).toEqual(["foo"]);
            expect(logSpy.mock.calls.map(([entry]) => entry.message)).toEqual([
                expect.stringContaining(`The field "note" is not loaded: "Feature" with value "${value}" fails to match the required pattern`),
            ]);
            expect(logSpy.mock.calls.map(([entry]) => entry.variant)).toEqual(["error"]);
            // Nothing is written: the yml stays as the hand left it.
            expect(configurationDAOMock).not.toHaveBeenCalled();
            logSpy.mockRestore();
        });

        it.each(OVER_A_STORED_KEY)("an update that sends %s keeps the key in the held field, and its save sends none", async (_title, sent) => {
            const fieldService = await loaded([note()]);

            const updated = await fieldService.updateField(NOTE, { ...sent(), label: "Note, saved" });

            expect({ label: updated.label, feature: updated.cloneValues().feature }).toEqual({ label: "Note, saved", feature: FEATURE });
            expect(heldKey(fieldService)).toBe(FEATURE);
            // The writer leaves alone a key it is not sent, so the yml keeps the key.
            expect(sentKeys()).toEqual([["ensureField", false]]);
        });

        it.each(WITHOUT_A_STORED_KEY)("an update of a field of the core that sends %s sends no key to the writer", async (_title, sent) => {
            const fieldService = await loaded([coreNote()]);

            await fieldService.updateField(NOTE, { ...sent(), label: "Note, saved" });

            expect(fieldService.getFieldById(NOTE).label).toBe("Note, saved");
            expect(sentKeys()).toEqual([["ensureField", false]]);
        });

        it("an update of a field with an empty key sends no key: the writer would delete a key it is sent as null", async () => {
            const fieldService = await loaded([note(null)]);

            await fieldService.updateField(NOTE, { ...note(null), label: "Note, saved" });

            expect(sentKeys()).toEqual([["ensureField", false]]);
        });

        it("an update keeps every other key of the save in the params", async () => {
            const fieldService = await loaded([note()]);

            await fieldService.updateField(NOTE, { ...note(), label: "Note, saved", description: "A note" });

            expect(savedOperations()).toEqual([{
                action: "ensureField",
                params: { _hid: NOTE, type: "field", fieldType: "string", bundle: "myField", bundleHid: "myField", name: "note", label: "Note, saved", description: "A note" },
            }]);
        });

        it("a change of the field type keeps the key in the held field, and no operation of it sends the key", async () => {
            const fieldService = await loaded([note()]);

            await fieldService.updateField(NOTE, { ...coreNote(), fieldType: "number" }, "test", [
                { kind: "changeType", entity: "parcel", field: "note", fromType: "string", toType: "number", convert: "keep" },
            ]);

            expect(heldKey(fieldService)).toBe(FEATURE);
            // The type change rewrites the stored yml, which holds the key. No ensureField goes with it.
            expect(sentKeys()).toEqual([["changeFieldType", false]]);
        });

        it("a rename with a decision keeps the key in the held field, and its ensureField sends none", async () => {
            const fieldService = await loaded([note()]);

            await fieldService.updateField(NOTE, { ...note(OTHER_FEATURE), label: "Remark" }, "test", [
                { kind: "rename", entity: "parcel", field: "note", from: "note", to: "remark", strategy: "move" },
            ]);

            expect(heldKey(fieldService)).toBe(FEATURE);
            expect(sentKeys()).toEqual([["ensureField", false], ["renameField", false]]);
        });

        it.each(WITHOUT_A_STORED_KEY)("a create that sends %s sends no key to the writer", async (_title, sent) => {
            const fieldService = await loaded([fields[0]]);

            const created = await fieldService.createField({ ...sent(), name: "remark", label: "Remark" });

            expect(created.name).toBe("remark");
            expect(sentKeys()).toEqual([["ensureField", false]]);
        });

        it("a create keeps every other key of the field in the params", async () => {
            const fieldService = await loaded([fields[0]]);

            await fieldService.createField({ ...note(), name: "remark", label: "Remark", optional: true });

            expect(savedOperations()).toEqual([{
                action: "ensureField",
                params: { _hid: NOTE, type: "field", fieldType: "string", bundle: "myField", bundleHid: "myField", name: "remark", label: "Remark", optional: true },
            }]);
        });
    });


});
