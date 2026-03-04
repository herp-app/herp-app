import { jest } from '@jest/globals';
import FieldWidgetService from "./FieldWidgetService.js";
import _ from 'lodash';
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import FieldService from "../fields/FieldService.js";
import FieldWidgetTypeService from "./FieldWidgetTypeService.js";
import FieldWidget from "./FieldWidget.js";

// @ts-ignore 
FieldWidgetService.getInstance = jest.fn().mockImplementation(() => { return new FieldWidgetService(); });

describe("FieldWidget Service Tests", () => {
    const field1 = ConfigurationGenerator.fields.fieldString();
    const widget1 = ConfigurationGenerator.fieldWidgets.stringMultiline(field1["_hid"].toString());

    const test = new TestSetup();

    beforeAll(async () => {
        test.disableSystemConfigurations();

        test.addConfiguration(field1);
        test.addConfiguration(widget1);
        await test.beforeAll();
        await FieldService.getInstance().init();
        await FieldWidgetTypeService.getInstance().init();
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

        expect(fieldWidgetService.getFieldWidgets().length).toBe(2);
        expect(fieldWidgetService.getFieldWidgets().data[1]).toBeInstanceOf(FieldWidget);
        expect(fieldWidgetService.getFieldWidgets().data[1].name).toEqual(widget1.name);
    });

    it("should load all fieldWidgets and save fieldWidgets without _hid", async () => {

        let myFieldWidgets = _.cloneDeep(widget1);
        delete myFieldWidgets._hid;

        test.mocks.ConfigurationService.getConfigurationsByType.mockImplementationOnce(() => [myFieldWidgets]);
        const fieldWidgetService = FieldWidgetService.getInstance();
        await fieldWidgetService.init();

        expect(fieldWidgetService.getFieldWidgets().length).toBe(2);
        expect(fieldWidgetService.getFieldWidgets().data[1]).toBeInstanceOf(FieldWidget);
        expect(fieldWidgetService.getFieldWidgets().data[1].label).toEqual(widget1.label);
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

        expect(fieldWidgetService.getFieldWidgets().length).toBe(2);
        expect(fieldWidgetService.getFieldWidgets().data[1].label).toEqual("FieldWidget Foobar");
        expect(fieldWidgetService.getFieldWidgets().data[1].description).toEqual("Have a drink at foo bar");
    });



    it("should return all fieldWidgets", async () => {
        const fieldWidgetService = FieldWidgetService.getInstance();
        await fieldWidgetService.init();

        expect(fieldWidgetService.getFieldWidgets().length).toBe(2);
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
        expect(fieldWidgetService.getFieldWidgets().data).toHaveLength(3);
    });


    it("should not create an existing fieldWidget", async () => {
        const fieldWidgetService = FieldWidgetService.getInstance();
        await fieldWidgetService.init();

        expect.assertions(1);

        try {
            await fieldWidgetService.createFieldWidget(widget1);
        } catch (e) {
            expect(e instanceof Error).toBeTruthy();
        }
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
        expect(fieldWidgetService.getFieldWidgets().data).toHaveLength(2);
        expect(fieldWidgetService.getFieldWidgets().data[1].label).toEqual("Super FieldWidget");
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