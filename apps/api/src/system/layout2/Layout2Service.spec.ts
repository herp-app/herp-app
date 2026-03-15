import { jest } from '@jest/globals';
import Layout2, { type ILayout2 } from "./Layout2.js";
import Layout2Service from "./Layout2Service.js";
import _ from 'lodash';
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import contentSystemConfiguration from "../content/ContentSystemConfigurations.js";
import FieldService from "../fields/FieldService.js";
import FieldWidgetService from "../fieldWidgets/FieldWidgetService.js";
import BundleService from "../bundles/BundleService.js";
import FieldWidgetTypeService from "../fieldWidgets/FieldWidgetTypeService.js";

// @ts-ignore
Layout2Service.getInstance = jest.fn().mockImplementation(() => { return new Layout2Service(); });

describe("Layout2 Service Tests", () => {

    const layouts: Array<ILayout2> = [
        ConfigurationGenerator.layouts2.oneColumn(),
        ConfigurationGenerator.layouts2.nested(),
    ];

    const test = new TestSetup();

    beforeAll(async () => {
        test.disableSystemConfigurations();
        contentSystemConfiguration();
        test.addConfiguration(layouts[0]);
        test.addConfiguration(layouts[1]);
        await test.beforeAll();
        await FieldService.getInstance().init();
        await FieldWidgetTypeService.getInstance().init();
        await FieldWidgetService.getInstance().init();
        await BundleService.getInstance().init();
        await Layout2Service.getInstance().init();
    });

    beforeEach(async () => {
        await test.beforeEach();
    });

    afterEach(async () => {
        await test.afterEach();
    });

    afterAll(async () => {
        test.afterAll();
    });

    it('smoke test', () => {
        expect(Layout2Service.getInstance()).toBeInstanceOf(Layout2Service);
    });

    it("should load all layouts", async () => {
        const layoutService = Layout2Service.getInstance();
        await layoutService.init();

        expect(layoutService.getLayouts()).toHaveLength(2);
        expect(layoutService.getLayouts().data[0]).toBeInstanceOf(Layout2);
        expect(layoutService.getLayouts().data[0].name).toEqual(layouts[0].name);
    });

    it("should load all layouts and save layouts without _hid", async () => {

        let myLayouts = _.cloneDeep(layouts);
        delete myLayouts[0]._hid;
        delete myLayouts[1]._hid;

        const layoutService = Layout2Service.getInstance();
        await layoutService.init();

        expect(layoutService.getLayouts()).toHaveLength(2);
        expect(layoutService.getLayouts().data[0]).toBeInstanceOf(Layout2);
        expect(layoutService.getLayouts().data[0].label).toEqual(layouts[0].label);
        expect(test.mocks.ConfigurationDAO.set).toHaveBeenCalledTimes(2);
    });


    it("should update a layout duplicate", async () => {
        test.mocks.ConfigurationService.getConfigurationsByType.mockImplementationOnce(async () => ([
            layouts[0],
            {
                ...layouts[0],
                label: "Layout2 Foobar",
            }
        ]));
        const layoutService = Layout2Service.getInstance();
        await layoutService.init();

        expect(layoutService.getLayouts()).toHaveLength(1);
        expect(layoutService.getLayouts().data[0].label).toEqual("Layout2 Foobar");
        expect(layoutService.getLayouts().data[0].root).toMatchObject(layouts[0].root);
    });



    it("should return all layouts", async () => {
        const layoutService = Layout2Service.getInstance();
        await layoutService.init();

        expect(layoutService.getLayouts()).toHaveLength(2);
    });


    it("should return a specific layout", async () => {
        const layoutService = Layout2Service.getInstance();
        await layoutService.init();
        const layout = layoutService.getLayoutById(layouts[0]._hid.toString());
        expect(layout.name).toBe(layouts[0].name);
    });

    it("should return undefined of a not existing specific layout", async () => {
        const layoutService = Layout2Service.getInstance();
        await layoutService.init();
        const layout = layoutService.getLayoutById("Layout2.5e464570b8bb5fe826741c97");
        expect(layout).toBeUndefined();
    });


    it("should create a layout", async () => {
        const layoutService = Layout2Service.getInstance();
        await layoutService.init();

        const newLayout = await layoutService.createLayout(ConfigurationGenerator.layouts2.twoColumns());

        expect(newLayout.name).toBe("two_columns");
        expect(newLayout).toHaveProperty("_hid");
        expect(layoutService.getLayouts()).toHaveLength(3);
    });


    it("should not create an existing layout", async () => {
        const layoutService = Layout2Service.getInstance();
        await layoutService.init();

        expect.assertions(1);

        try {
            await layoutService.createLayout(layouts[0]);
        } catch (e) {
            expect(e instanceof Error).toBeTruthy();
        }
    });



    it("should update a layout", async () => {
        const layoutService = Layout2Service.getInstance();
        await layoutService.init();

        const newLayout = await layoutService.updateLayout(
            layouts[0]._hid.toString(),
            {
                ...layouts[0],
                label: "Super Layout2",
                name: "layoutBar",
            }
        );

        expect(newLayout.label).toBe("Super Layout2");
        expect(newLayout).toHaveProperty("_hid");
        expect(layoutService.getLayouts()).toHaveLength(2);
        expect(layoutService.getLayouts().data[0].label).toEqual("Super Layout2");
    });

    it("should not update a not existing layout", async () => {
        const layoutService = Layout2Service.getInstance();
        await layoutService.init();

        expect.assertions(1);

        try {
            await layoutService.updateLayout(
                "Layout2.5e46457051e6aab371ec6688",
                layouts[0],
            );
        } catch (e) {
            expect(e instanceof Error).toBeTruthy();
        }
    });

});
