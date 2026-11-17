import { jest } from '@jest/globals';
import ConfigurationDAO from "../configurations/ConfigurationDAO.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import Bundle from "./Bundle.js";
import type { IBundle } from "./Bundle.js";
import BundleService from "./BundleService.js";
import _ from 'lodash';
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import FilterService from "../filters/FilterService.js";
import BundleSchema from "./BundleSchema.js";
import contentSystemConfiguration from "../content/ContentSystemConfigurations.js";
import FieldService from "../fields/FieldService.js";
import ConfigTypeRegistry from "../configTypes/ConfigTypeRegistry.js";

/**
 * @file BundleService: loads the bundles of the configuration (a later document of the same name
 * wins, a document without a hid gets one), answers them by name, by hid and by a filtered list, and
 * creates and updates them. Bundle is a registered config type, so SchemaService answers it only once
 * the registry has loaded its schema classes.
 */

// @ts-ignore
BundleService.getInstance = jest.fn().mockImplementation(() => { return new BundleService(); });

describe("Bundle App Tests", () => {
    const bundles: Array<IBundle> = [
        {
            _hid: "Bundle.5e464570b8bb5fe826741c97",
            type: "bundle",
            name: "bundleFoo",
            label: "Bundle Foo",
        },
        {
            _hid: "Bundle.5e46457051e6aab371ec6667",
            type: "bundle",
            name: "bundleBar",
            label: "Bundle Bar",
        },
    ];

    const configurationServiceMock = jest.spyOn(ConfigurationService.getInstance(), "getConfigurationsByType");


    // Disable system configurations for this tests
    const systemConfigurationServiceMock = jest.spyOn(SystemConfigurationService.getInstance(), "getConfigurationsByType");
    const configurationDAOMock = jest.spyOn(ConfigurationDAO.getInstance(), "set");

    beforeAll(async () => {
        contentSystemConfiguration();
        configurationServiceMock.mockResolvedValue([]);
        configurationDAOMock.mockResolvedValue(undefined);
        await FieldService.getInstance().init();
        await ConfigTypeRegistry.getInstance().loadRuntime();
    });

    beforeEach(() => {
        systemConfigurationServiceMock.mockImplementation(() => ([]));
        configurationServiceMock.mockImplementation(async () => (bundles));
        configurationDAOMock.mockImplementation(async item => {});
    });

    afterEach(() => {
        systemConfigurationServiceMock.mockClear();
        configurationServiceMock.mockClear();
        configurationDAOMock.mockClear();
    });

    it('smoke test', () => {
        expect(BundleService.getInstance()).toBeInstanceOf(BundleService);
    });


    it("should load all bundles", async () => {
        const bundleService = BundleService.getInstance();
        await bundleService.init();

        expect(bundleService.getBundles().data).toHaveLength(2);
        expect(bundleService.getBundles().length).toBe(2);
        expect(bundleService.getBundles().data[0]).toBeInstanceOf(Bundle);
        expect(bundleService.getBundles().data[0].name).toEqual(bundles[0].name);
        expect(configurationDAOMock).not.toHaveBeenCalled();
    });

    it("should load all bundles and save bundles without _hid", async () => {
        let myBundles = _.cloneDeep(bundles);
        delete myBundles[0]._hid;
        delete myBundles[1]._hid;
        
        configurationServiceMock.mockImplementationOnce(async () => (myBundles));
        const bundleService = BundleService.getInstance();
        await bundleService.init();

        expect(bundleService.getBundles().data).toHaveLength(2);
        expect(bundleService.getBundles().length).toBe(2);
        expect(bundleService.getBundles().data[0]).toBeInstanceOf(Bundle);
        expect(bundleService.getBundles().data[0].name).toEqual(bundles[0].name);
        expect(configurationDAOMock).toHaveBeenCalledTimes(2);
    });

    it("should load a bundle duplicate and update the values", async () => {
        configurationServiceMock.mockImplementationOnce(async () => ([
            bundles[0],
            {
                ...bundles[0],
                label: "Bundle Foobar",
                description: "Have a drink at foo bar",
            }
        ]));
        const bundleService = BundleService.getInstance();
        await bundleService.init();

        expect(bundleService.getBundles().data).toHaveLength(1);
        expect(bundleService.getBundles().length).toBe(1);
        expect(bundleService.getBundles().data[0].label).toEqual("Bundle Foobar");
        expect(bundleService.getBundles().data[0].description).toEqual("Have a drink at foo bar");
    });

    
    it("should return all bundles", async () => {
        const bundleService = BundleService.getInstance();
        await bundleService.init();

        expect(bundleService.getBundles()).toHaveLength(2);
    });

    it("should limit and skip bundles", async () => {
        const newBundles = [
            ConfigurationGenerator.bundles.bundle(),
            ConfigurationGenerator.bundles.bundle(),
            ConfigurationGenerator.bundles.bundle(),
        ];
        configurationServiceMock.mockImplementationOnce(async () => ([
            ...bundles,
            ...newBundles,
        ]));

        const bundleService = BundleService.getInstance();
        await bundleService.init();

        const result = bundleService.getBundles({limit: 3, skip: 2});
        expect(result.length).toBe(5);
        expect(result.data).toHaveLength(3);
        expect(result.data[0].name).toBe(newBundles[0].name);
        expect(result.data[1].name).toBe(newBundles[1].name);
        expect(result.data[2].name).toBe(newBundles[2].name);
    });


    it("should filter bundles", async () => {
        configurationServiceMock.mockImplementationOnce(async () => ([
            ConfigurationGenerator.bundles.bundle(),
            ConfigurationGenerator.bundles.bundle(),
            ConfigurationGenerator.bundles.bundle(),
            ...bundles,
            ConfigurationGenerator.bundles.bundle(),
            ConfigurationGenerator.bundles.bundle(),
            ConfigurationGenerator.bundles.bundle(),
        ]));

        const bundleService = BundleService.getInstance();
        await bundleService.init();

        const filter = FilterService.getInstance().getFilterSchema(new BundleSchema()).build({fields: {name: {$regex: "bundle"}}});

        const result = bundleService.getBundles({filter});
        expect(result.length).toBe(2);
        expect(result.data).toHaveLength(2);
        expect(result.data[0].name).toBe(bundles[0].name);
        expect(result.data[1].name).toBe(bundles[1].name);
    });

    it("should return a specific bundle", async () => {
        const bundleService = BundleService.getInstance();
        await bundleService.init();
        const bundle = bundleService.getBundleById("Bundle.5e464570b8bb5fe826741c97");
        expect(bundle.name).toBe("bundleFoo");
    });

    it("should return undefined of a not existing specific bundle", async () => {
        const bundleService = BundleService.getInstance();
        await bundleService.init();
        const bundle = bundleService.getBundleById("BaseCollection.5e464570b8bb5fe826741c97");
        expect(bundle).toBeUndefined();
    });



    it("should create a bundle", async () => {
        const bundleService = BundleService.getInstance();
        await bundleService.init();

        const newBundle = await bundleService.createBundle({
            label: "Foo",
            name: "foo",
            type: "bundle",
        });

        expect(newBundle.name).toBe("foo");
        expect(newBundle).toHaveProperty("_hid");
        expect(bundleService.getBundles().length).toBe(3);
        expect(bundleService.getBundles().data).toHaveLength(3);
        expect(bundleService.getBundles().data[2].label).toEqual("Foo");
    });

    it("should not create an existing bundle", async () => {
        const bundleService = BundleService.getInstance();
        await bundleService.init();

        expect.assertions(1);

        try {
            await bundleService.createBundle({
                label: "Foo",
                name: "bundleFoo",
                type: "bundle",
            });
        } catch (e) {
            expect(e instanceof Error).toBeTruthy();
        }
    });



    it("should update a bundle", async () => {
        const bundleService = BundleService.getInstance();
        await bundleService.init();

        const newBundle = await bundleService.updateBundle(
            "Bundle.5e46457051e6aab371ec6667", 
            {
                label: "BarBar",
                name: "bundleBar",
                type: "bundle",
            }
        );

        expect(newBundle.label).toBe("BarBar");
        expect(newBundle).toHaveProperty("_hid");
        expect(bundleService.getBundles().length).toBe(2);
        expect(bundleService.getBundles().data).toHaveLength(2);
        expect(bundleService.getBundles().data[1].label).toEqual("BarBar");
    });

    it("should not update a not existing bundle", async () => {
        const bundleService = BundleService.getInstance();
        await bundleService.init();

        expect.assertions(1);

        try {
            await bundleService.updateBundle(
                "BaseCollection.5e46457051e6aab371ec6688",
                {
                    label: "Foo",
                    name: "bundleFoo",
                    type: "bundle",
                }
            );
        } catch (e) {
            expect(e instanceof Error).toBeTruthy();
        }
    });

    
    
});