import { jest } from '@jest/globals';
import FieldWidgetService from "./FieldWidgetService.js";
import _ from 'lodash';
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import FieldService from "../fields/FieldService.js";
import FieldWidgetTypeService from "./FieldWidgetTypeService.js";
import FieldWidget from "./FieldWidget.js";
import contentSystemConfiguration from "../content/ContentSystemConfigurations.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import BundleService from "../bundles/BundleService.js";
import MigrationService from "../migrations/MigrationService.js";
import { legacyFieldWidgetParams } from "../../../test/configTypes/legacyDesignerParams.js";

/**
 * @file Unit tests of FieldWidgetService: loading, creating and updating field widgets (each of a
 * widget type, for a field), and the `ensureFieldWidget` params of a create and an update, built
 * through the registered FieldWidget descriptor (ConfigTypeRegistry.toParams). The params must
 * equal legacyFieldWidgetParams, key order included. A code type with a schema accepts the injected
 * `labelPlacement` option, a schemaless code type keeps its raw configuration untouched.
 */

// @ts-ignore
FieldWidgetService.getInstance = jest.fn().mockImplementation(() => { return new FieldWidgetService(); });

// @ts-ignore
BundleService.getInstance = jest.fn().mockImplementation(() => ({
    getBundleById: jest.fn().mockReturnValue({ name: "myBundle" }),
    init: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
}));

/** MigrationService's one stand-in: the operations of every save are read back from its calls. */
const createAndApplyMigration = jest.fn<MigrationService["createAndApplyMigration"]>().mockResolvedValue(null);

// @ts-ignore
MigrationService.getInstance = jest.fn().mockImplementation(() => ({ createAndApplyMigration }));

describe("FieldWidget App Tests", () => {
    const field1 = ConfigurationGenerator.fields.fieldString();
    const widget1 = ConfigurationGenerator.fieldWidgets.stringMultiline(field1["_hid"].toString());

    const test = new TestSetup();

    beforeAll(async () => {
        test.disableSystemConfigurations();
        contentSystemConfiguration();
        test.addConfiguration(field1);
        test.addConfiguration(widget1);
        await test.beforeAll();
        await FieldService.getInstance().init();
        await FieldWidgetTypeService.getInstance().init();
        jest.spyOn(SystemConfigurationService.getInstance(), "getConfigurationsByType").mockReturnValue([]);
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

    it('smoke test', () => {
        expect(FieldWidgetService.getInstance()).toBeInstanceOf(FieldWidgetService);
    });

    it("should load all fieldWidgets", async () => {
        const fieldWidgetService = FieldWidgetService.getInstance();
        await fieldWidgetService.init();

        expect(fieldWidgetService.getFieldWidgets().length).toBe(1);
        expect(fieldWidgetService.getFieldWidgets().data[0]).toBeInstanceOf(FieldWidget);
        expect(fieldWidgetService.getFieldWidgets().data[0].name).toEqual(widget1.name);
    });

    it("should load all fieldWidgets and save fieldWidgets without _hid", async () => {

        let myFieldWidgets = _.cloneDeep(widget1);
        delete myFieldWidgets._hid;

        test.mocks.ConfigurationService.getConfigurationsByType.mockImplementationOnce(() => [myFieldWidgets]);
        const fieldWidgetService = FieldWidgetService.getInstance();
        await fieldWidgetService.init();

        expect(fieldWidgetService.getFieldWidgets().length).toBe(1);
        expect(fieldWidgetService.getFieldWidgets().data[0]).toBeInstanceOf(FieldWidget);
        expect(fieldWidgetService.getFieldWidgets().data[0].label).toEqual(widget1.label);
        expect(test.mocks.ConfigurationDAO.set).toHaveBeenCalledTimes(1);
    });


    it("should update a fieldWidget duplicate", async () => {
        test.mocks.ConfigurationService.getConfigurationsByType.mockImplementationOnce(async () => ([
            widget1,
            {
                ...widget1,
                label: "FieldWidget Foobar",
                description: "Have a drink at foo bar",
            }
        ]));
        const fieldWidgetService = FieldWidgetService.getInstance();
        await fieldWidgetService.init();

        expect(fieldWidgetService.getFieldWidgets().length).toBe(1);
        expect(fieldWidgetService.getFieldWidgets().data[0].label).toEqual("FieldWidget Foobar");
        expect(fieldWidgetService.getFieldWidgets().data[0].description).toEqual("Have a drink at foo bar");
    });



    it("should return all fieldWidgets", async () => {
        const fieldWidgetService = FieldWidgetService.getInstance();
        await fieldWidgetService.init();

        expect(fieldWidgetService.getFieldWidgets().length).toBe(1);
    });


    it("should return a specific fieldWidget", async () => {
        const fieldWidgetService = FieldWidgetService.getInstance();
        await fieldWidgetService.init();
        const fieldWidget = fieldWidgetService.getFieldWidgetById(widget1._hid.toString());
        expect(fieldWidget.name).toBe(widget1.name);
    });

    it("should return undefined of a not existing specific fieldWidget", async () => {
        const fieldWidgetService = FieldWidgetService.getInstance();
        await fieldWidgetService.init();
        const fieldWidget = fieldWidgetService.getFieldWidgetById("FieldWidget.5e464570b8bb5fe826741c97");
        expect(fieldWidget).toBeUndefined();
    });


    it("should create a fieldWidget", async () => {
        const fieldWidgetService = FieldWidgetService.getInstance();
        await fieldWidgetService.init();

        const newFieldWidget = await fieldWidgetService.createFieldWidget({
            ...ConfigurationGenerator.fieldWidgets.stringMultiline("Field__string.611cd68ff5e47a6879d9070e"),
            name: "fooFieldWidget",
        });

        expect(newFieldWidget.name).toBe("fooFieldWidget");
        expect(newFieldWidget).toHaveProperty("_hid");
        expect(fieldWidgetService.getFieldWidgets().data).toHaveLength(2);
    });


    it("should return the existing fieldWidget when creating a duplicate", async () => {
        const fieldWidgetService = FieldWidgetService.getInstance();
        await fieldWidgetService.init();

        const existing = fieldWidgetService.getFieldWidgets().data[0];

        // createFieldWidget is idempotent (create-or-update on name+bundle)
        const result = await fieldWidgetService.createFieldWidget(widget1);

        expect(result._hid.toString()).toBe(existing._hid.toString());
        expect(fieldWidgetService.getFieldWidgets().data).toHaveLength(1);
    });


    it("should update a fieldWidget", async () => {
        const fieldWidgetService = FieldWidgetService.getInstance();
        await fieldWidgetService.init();

        const newFieldWidget = await fieldWidgetService.updateFieldWidget(
            widget1._hid.toString(),
            {
                ...widget1,
                label: "Super FieldWidget",
                name: "fieldWidgetBar",
            }
        );

        expect(newFieldWidget.label).toBe("Super FieldWidget");
        expect(newFieldWidget).toHaveProperty("_hid");
        expect(fieldWidgetService.getFieldWidgets().data).toHaveLength(1);
        expect(fieldWidgetService.getFieldWidgets().data[0].label).toEqual("Super FieldWidget");
    });

    it("a create and an update send the migration the expected params, in the expected key order", async () => {
        const fieldWidgetService = FieldWidgetService.getInstance();
        await fieldWidgetService.init();
        // The params of the one operation the last save handed MigrationService.
        const lastParams = () => {
            const calls = createAndApplyMigration.mock.calls;
            return calls[calls.length - 1][3][0].params;
        };
        const widget = {
            ...ConfigurationGenerator.fieldWidgets.stringMultiline(field1._hid.toString()),
            _hid: "FieldWidget.5e46457051e6aab371ec6699",
            name: "parcelNotes",
            label: "Parcel notes",
            description: "Notes of a parcel",
            configuration: { minRows: 3 },
        };

        const created = await fieldWidgetService.createFieldWidget(widget);
        const createParams = lastParams();
        expect(Object.entries(createParams)).toEqual(Object.entries(legacyFieldWidgetParams(created.values, "myBundle")));
        expect(createParams).toStrictEqual(legacyFieldWidgetParams(created.values, "myBundle"));
        expect(createParams).toMatchObject({
            _hid: "FieldWidget.5e46457051e6aab371ec6699", bundle: "myBundle", bundleHid: "Bundle.60225c7f7b6d3248e45a5f00",
            widgetType: "FieldWidgetType.61b9e2a62bc24cb4aa9440e7", forField: field1._hid.toString(), description: "Notes of a parcel",
        });

        const updated = await fieldWidgetService.updateFieldWidget("FieldWidget.5e46457051e6aab371ec6699", {
            ...widget,
            label: "Notes",
            description: undefined,
            configuration: {},
        });
        const updateParams = lastParams();
        expect(Object.entries(updateParams)).toEqual(Object.entries(legacyFieldWidgetParams(updated.values, "myBundle")));
        expect(updateParams).toStrictEqual(legacyFieldWidgetParams(updated.values, "myBundle"));
        expect(updateParams).toMatchObject({ _hid: "FieldWidget.5e46457051e6aab371ec6699", label: "Notes" });
    });

    it("should not update a not existing fieldWidget", async () => {
        const fieldWidgetService = FieldWidgetService.getInstance();
        await fieldWidgetService.init();

        expect.assertions(1);

        try {
            await fieldWidgetService.updateFieldWidget(
                "FieldWidget.5e46457051e6aab371ec6688",
                widget1,
            );
        } catch (e) {
            expect(e instanceof Error).toBeTruthy();
        }
    });


    it("should keep configuration.labelPlacement on a code type that has a schema", async () => {
        const fieldWidgetService = FieldWidgetService.getInstance();
        await fieldWidgetService.init();

        const textareaType = FieldWidgetTypeService.getInstance().getFieldWidgetTypeById("FieldWidgetType.61b9e2a62bc24cb4aa9440e7");
        expect(textareaType?.effectiveConfigurationSchema).toHaveProperty("labelPlacement");

        const widget = await fieldWidgetService.createFieldWidget({
            ...ConfigurationGenerator.fieldWidgets.stringMultiline(field1["_hid"].toString()),
            name: "leftLabelledTextarea",
            configuration: { labelPlacement: "left", autoResize: false },
        });

        expect(widget.values.configuration).toMatchObject({ labelPlacement: "left", autoResize: false });
    });

    it("should leave the raw configuration of a schemaless code type untouched", async () => {
        const fieldWidgetService = FieldWidgetService.getInstance();
        await fieldWidgetService.init();

        const colorTypeHid = "FieldWidgetType.67ce1a01b3f4e7a1c0d5e003";
        expect(FieldWidgetTypeService.getInstance().getFieldWidgetTypeById(colorTypeHid)?.effectiveConfigurationSchema).toBeUndefined();

        const configuration = { hideLabel: true, labelPlacement: "left", swatches: ["#ffffff"] };
        const widget = await fieldWidgetService.createFieldWidget({
            ...ConfigurationGenerator.fieldWidgets.stringMultiline(field1["_hid"].toString()),
            name: "plainColor",
            widgetType: colorTypeHid,
            configuration,
        });

        expect(widget.values.configuration).toEqual(configuration);
    });


    it("should not create a fieldWidget with not existing fieldType", async () => {
        const fieldWidgetService = FieldWidgetService.getInstance();
        await fieldWidgetService.init();

        expect.assertions(1);

        try {
            await fieldWidgetService.createFieldWidget({
                ...widget1,
                widgetType: "FieldWidgetType.61e81fa178f2c2f9f27e4459",
            });
        } catch (e) {
            expect(e instanceof Error).toBeTruthy();
        }
    });


});
