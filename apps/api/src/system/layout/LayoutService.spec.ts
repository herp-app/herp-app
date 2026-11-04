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
import { legacyLayoutParams } from "../../../test/configTypes/legacyDescriptors.js";

/**
 * @file Unit tests of LayoutService: loading, creating and updating layouts, and the `ensureLayout`
 * params of a create and an update, built through the registered Layout descriptor
 * (ConfigTypeRegistry.toParams) — the object its former hand-written builder built
 * (legacyLayoutParams), key order included.
 */

// @ts-ignore
LayoutService.getInstance = jest.fn().mockImplementation(() => { return new LayoutService(); });

// @ts-ignore
BundleService.getInstance = jest.fn().mockImplementation(() => ({
    getBundleById: jest.fn().mockReturnValue({ name: "myBundle" }),
    init: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
}));

/** MigrationService's one stand-in: the operations of every save are read back from its calls. */
const createAndApplyMigration = jest.fn<MigrationService["createAndApplyMigration"]>().mockResolvedValue(null);

// @ts-ignore
MigrationService.getInstance = jest.fn().mockImplementation(() => ({ createAndApplyMigration }));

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

    it("a create and an update hand the migration the params the former builder built, key order included", async () => {
        const layoutService = LayoutService.getInstance();
        await layoutService.init();
        // The params of the one operation the last save handed MigrationService.
        const lastParams = () => {
            const calls = createAndApplyMigration.mock.calls;
            return calls[calls.length - 1][3][0].params;
        };
        const layout: ILayout = {
            ...ConfigurationGenerator.layouts.twoColumns(),
            _hid: "Layout.6ae87fe02492cdd938331bd2",
            name: "parcelLayout",
            label: "Parcel",
        };

        const created = await layoutService.createLayout(layout);
        const createParams = lastParams();
        expect(Object.entries(createParams)).toEqual(Object.entries(legacyLayoutParams(created.values, "myBundle")));
        expect(createParams).toStrictEqual(legacyLayoutParams(created.values, "myBundle"));
        expect(createParams.root).toBe(created.values.root);
        expect(createParams).toMatchObject({ _hid: "Layout.6ae87fe02492cdd938331bd2", bundle: "myBundle", label: "Parcel" });

        const updated = await layoutService.updateLayout("Layout.6ae87fe02492cdd938331bd2", { ...layout, label: "Parcels" });
        const updateParams = lastParams();
        expect(Object.entries(updateParams)).toEqual(Object.entries(legacyLayoutParams(updated.values, "myBundle")));
        expect(updateParams).toStrictEqual(legacyLayoutParams(updated.values, "myBundle"));
        expect(updateParams.root).toBe(updated.values.root);
        expect(updateParams).toMatchObject({ _hid: "Layout.6ae87fe02492cdd938331bd2", label: "Parcels" });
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
