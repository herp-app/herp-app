import { jest } from '@jest/globals';
import Layout, { type ILayout } from "./Layout.js";
import LayoutService from "./LayoutService.js";
import _ from 'lodash';
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import contentSystemConfiguration from "../content/ContentSystemConfigurations.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import FieldService from "../fields/FieldService.js";
import BundleService from "../bundles/BundleService.js";
import MigrationService from "../migrations/MigrationService.js";

// @ts-ignore
LayoutService.getInstance = jest.fn().mockImplementation(() => { return new LayoutService(); });

// @ts-ignore
BundleService.getInstance = jest.fn().mockImplementation(() => ({
    getBundleById: jest.fn().mockReturnValue({ name: "myBundle" }),
    init: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
}));

// @ts-ignore
MigrationService.getInstance = jest.fn().mockImplementation(() => ({
    createAndApplyMigration: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
}));

describe("Layout App Tests", () => {

    const layouts: Array<ILayout> = [
        ConfigurationGenerator.layouts.oneColumn(),
        ConfigurationGenerator.layouts.nested(),
    ];

    const test = new TestSetup();

    beforeAll(async () => {
        test.disableSystemConfigurations();
        contentSystemConfiguration();
        test.addConfiguration(layouts[0]);
        test.addConfiguration(layouts[1]);
        await test.beforeAll();
        await FieldService.getInstance().init();
        jest.spyOn(SystemConfigurationService.getInstance(), "getConfigurationsByType").mockReturnValue([]);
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
        expect(LayoutService.getInstance()).toBeInstanceOf(LayoutService);
    });

    it("should load all layouts", async () => {
        const layoutService = LayoutService.getInstance();
        await layoutService.init();

        expect(layoutService.getLayouts()).toHaveLength(2);
        expect(layoutService.getLayouts().data[0]).toBeInstanceOf(Layout);
        expect(layoutService.getLayouts().data[0].name).toEqual(layouts[0].name);
    });

    it("should load all layouts and save layouts without _hid", async () => {

        let myLayouts = _.cloneDeep(layouts);
        delete myLayouts[0]._hid;
        delete myLayouts[1]._hid;

        test.mocks.ConfigurationService.getConfigurationsByType.mockImplementationOnce(() => myLayouts);
        const layoutService = LayoutService.getInstance();
        await layoutService.init();

        expect(layoutService.getLayouts()).toHaveLength(2);
        expect(layoutService.getLayouts().data[0]).toBeInstanceOf(Layout);
        expect(layoutService.getLayouts().data[0].label).toEqual(layouts[0].label);
        expect(test.mocks.ConfigurationDAO.set).toHaveBeenCalledTimes(2);
    });


    it("should update a layout duplicate", async () => {
        test.mocks.ConfigurationService.getConfigurationsByType.mockImplementationOnce(async () => ([
            layouts[0],
            {
                ...layouts[0],
                label: "Layout Foobar",
            }
        ]));
        const layoutService = LayoutService.getInstance();
        await layoutService.init();

        expect(layoutService.getLayouts()).toHaveLength(1);
        expect(layoutService.getLayouts().data[0].label).toEqual("Layout Foobar");
        expect(layoutService.getLayouts().data[0].root).toMatchObject(layouts[0].root);
    });



    it("should return all layouts", async () => {
        const layoutService = LayoutService.getInstance();
        await layoutService.init();

        expect(layoutService.getLayouts()).toHaveLength(2);
    });


    it("should return a specific layout", async () => {
        const layoutService = LayoutService.getInstance();
        await layoutService.init();
        const layout = layoutService.getLayoutById(layouts[0]._hid.toString());
        expect(layout.name).toBe(layouts[0].name);
    });

    it("should return undefined of a not existing specific layout", async () => {
        const layoutService = LayoutService.getInstance();
        await layoutService.init();
        const layout = layoutService.getLayoutById("Layout.5e464570b8bb5fe826741c97");
        expect(layout).toBeUndefined();
    });


    it("should create a layout", async () => {
        const layoutService = LayoutService.getInstance();
        await layoutService.init();

        const newLayout = await layoutService.createLayout(ConfigurationGenerator.layouts.twoColumns());

        expect(newLayout.name).toBe("two_columns");
        expect(newLayout).toHaveProperty("_hid");
        expect(layoutService.getLayouts()).toHaveLength(3);
    });


    it("should not create an existing layout", async () => {
        const layoutService = LayoutService.getInstance();
        await layoutService.init();

        expect.assertions(1);

        try {
            await layoutService.createLayout(layouts[0]);
        } catch (e) {
            expect(e instanceof Error).toBeTruthy();
        }
    });



    it("should update a layout", async () => {
        const layoutService = LayoutService.getInstance();
        await layoutService.init();

        const newLayout = await layoutService.updateLayout(
            layouts[0]._hid.toString(),
            {
                ...layouts[0],
                label: "Super Layout",
                name: "layoutBar",
            }
        );

        expect(newLayout.label).toBe("Super Layout");
        expect(newLayout).toHaveProperty("_hid");
        expect(layoutService.getLayouts()).toHaveLength(2);
        expect(layoutService.getLayouts().data[0].label).toEqual("Super Layout");
    });

    it("should not update a not existing layout", async () => {
        const layoutService = LayoutService.getInstance();
        await layoutService.init();

        expect.assertions(1);

        try {
            await layoutService.updateLayout(
                "Layout.5e46457051e6aab371ec6688",
                layouts[0],
            );
        } catch (e) {
            expect(e instanceof Error).toBeTruthy();
        }
    });

});
