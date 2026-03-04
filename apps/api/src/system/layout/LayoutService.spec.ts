import { jest } from '@jest/globals';
import Layout, { type ILayout } from "./Layout.js";
import LayoutService from "./LayoutService.js";
import _ from 'lodash';
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import contentSystemConfiguration from "../content/ContentSystemConfigurations.js";
import type { ILayoutEmbedded } from "./embedded/LayoutEmbedded.js";
import FieldService from "../fields/FieldService.js";
import FieldWidgetService from "../fieldWidgets/FieldWidgetService.js";
import BundleService from "../bundles/BundleService.js";
import FieldWidgetTypeService from "../fieldWidgets/FieldWidgetTypeService.js";

// @ts-ignore 
LayoutService.getInstance = jest.fn().mockImplementation(() => { return new LayoutService(); });

describe("Layout Service Tests", () => {

    const layouts: Array<ILayout> = [
        ConfigurationGenerator.layouts.oneColumn(),
        ConfigurationGenerator.layouts.bricked(),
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
        await LayoutService.getInstance().init();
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
                tooltip: "Have a drink at foo bar",
            }
        ]));
        const layoutService = LayoutService.getInstance();
        await layoutService.init();

        expect(layoutService.getLayouts()).toHaveLength(1);
        expect(layoutService.getLayouts().data[0].label).toEqual("Layout Foobar");
        expect(layoutService.getLayouts().data[0].rows).toMatchObject(layouts[0].rows);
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


    it("should create an layout", async () => {
        const layoutService = LayoutService.getInstance();
        await layoutService.init();

        const newLayout = await layoutService.createLayout(ConfigurationGenerator.layouts.threeColumns());

        expect(newLayout.name).toBe("three_columns");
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


    describe("Layout Embedded Tests", () => {

        const layoutEmbedded: Array<ILayoutEmbedded> = [
            ConfigurationGenerator.layouts.embedded(),
            ConfigurationGenerator.layouts.embedded(),
        ];

        const testEmbedded = new TestSetup();

        beforeAll(async () => {
            testEmbedded.disableSystemConfigurations();
            contentSystemConfiguration();
            testEmbedded.addConfiguration(layoutEmbedded[0]);
            testEmbedded.addConfiguration(layoutEmbedded[1]);
            await testEmbedded.beforeAll();
            await LayoutService.getInstance().init();
        });

        beforeEach(async () => {
            await testEmbedded.beforeEach();
        });

        afterEach(async () => {
            await testEmbedded.afterEach();
        });

        afterAll(async () => {
            testEmbedded.afterAll();
        });
        
        it("should return all layout embedded", async () => {
            const layoutService = LayoutService.getInstance();
            await layoutService.init();
    
            expect(layoutService.getLayoutEmbedded()).toHaveLength(2);
        });
    
    
        it("should return a specific layout embedded", async () => {
            const layoutService = LayoutService.getInstance();
            await layoutService.init();
            const result = layoutService.getLayoutEmbeddedById(layoutEmbedded[0]._hid.toString());
            expect(result.name).toBe(layoutEmbedded[0].name);
        });
    });
    
    
});