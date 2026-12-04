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
import MigrationService from "../migrations/MigrationService.js";
import SystemLogMessageService from "../systemLogMessages/SystemLogMessageService.js";
import { validateAppConfigurations } from "../apps/configuration/validateAppConfigurations.js";

/**
 * @file BundleService: loads the bundles of the configuration (a later document of the same name
 * wins, a document without a hid gets one), answers them by name, by hid and by a filtered list, and
 * creates and updates them. `requires` of a bundle is maintained by hand in the yml: a load takes
 * it as it stands and a save leaves it alone. A bundle with a broken list loads without the list.
 * The load reports the problems in one entry of the system log and writes no file back, so the yml
 * keeps the list as the admin wrote it. A delivery with a broken list is still refused. A bundle
 * whose document does not build for another reason is left out, and the load reports it with one
 * entry of its own. Bundle is a registered config type, so SchemaService answers it only once the
 * registry has loaded its schema classes.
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
    const log = jest.spyOn(SystemLogMessageService.getInstance(), "log");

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

    describe("requires, which is maintained by hand in the yml", () => {
        const FOO = "Bundle.5e464570b8bb5fe826741c97";
        const BAR = "Bundle.5e46457051e6aab371ec6667";
        /** A third bundle, only named in a list (generated with `herp-cli hid`). */
        const THIRD = "Bundle.6b0caaa6f4198034d92156fb";

        const requires = [{ bundle: BAR, label: "Bundle Bar" }];
        const withRequires: Array<IBundle> = [{ ...bundles[0], requires }, bundles[1]];

        let migrate: jest.SpiedFunction<MigrationService["createAndApplyMigration"]>;

        /** The params of the operation the last save handed MigrationService. */
        const lastParams = () => {
            const calls = migrate.mock.calls;
            return calls[calls.length - 1][3][0].params;
        };

        beforeEach(() => {
            migrate = jest.spyOn(MigrationService.getInstance(), "createAndApplyMigration").mockResolvedValue(null);
        });

        afterEach(() => {
            migrate.mockRestore();
        });

        it("loads the list as it stands in the yml and writes no file back", async () => {
            configurationServiceMock.mockImplementationOnce(async () => (withRequires));
            const bundleService = BundleService.getInstance();
            await bundleService.init();

            expect(bundleService.getBundleById(FOO).values.requires).toStrictEqual(requires);
            expect(Object.keys(bundleService.getBundleById(BAR).values)).not.toContain("requires");
            expect(configurationDAOMock).not.toHaveBeenCalled();
        });

        it("loads a bundle whose yml has an empty `requires:` key, and writes it back without the key", async () => {
            configurationServiceMock.mockImplementationOnce(async () => ([{ ...bundles[0], requires: null }, bundles[1]]));
            const bundleService = BundleService.getInstance();
            await bundleService.init();

            expect(bundleService.getBundles().data.map((bundle) => bundle.name)).toEqual(["bundleFoo", "bundleBar"]);
            expect(configurationDAOMock).toHaveBeenCalledTimes(1);
            expect(configurationDAOMock.mock.calls[0][0]).toStrictEqual(bundles[0]);
        });

        describe("a broken list in the yml", () => {
            /** A hid with one digit too few: the slip of a copy by hand. */
            const TYPO = "Bundle.5e46457051e6aab371ec666";
            const withUnknownKey = { bundle: BAR, version: "1.0.0" };
            /** A name where a hid belongs, a hid with a typo and an entry with a key it does not know. */
            const broken = [{ bundle: "bundleBar" }, { bundle: TYPO }, withUnknownKey];
            /** What the entry of the system log says when a write of the yml waits for the repair. */
            const WAITS = "is not written back";

            it("loads the bundle without the list, reports every problem in one entry and writes no file back", async () => {
                const document: IBundle = { ...bundles[0], requires: broken };
                configurationServiceMock.mockImplementationOnce(async () => ([document, bundles[1]]));
                const bundleService = BundleService.getInstance();
                await bundleService.init();

                expect(bundleService.getBundles().data.map((bundle) => bundle.name)).toEqual(["bundleFoo", "bundleBar"]);
                expect(bundleService.getBundleById(FOO).values).toStrictEqual(bundles[0]);
                // The yml keeps the list as the admin wrote it, so he can repair it.
                expect(configurationDAOMock).not.toHaveBeenCalled();
                expect(document.requires).toBe(broken);

                expect(log).toHaveBeenCalledTimes(1);
                const entry = log.mock.calls[0][0];
                expect(entry).toMatchObject({ variant: "error", source: "server", category: "administration" });
                expect(entry.message).toContain('"bundleFoo"');
                expect(entry.message).toContain('requires[0]: bundle "bundleBar" is not the hid of a bundle');
                expect(entry.message).toContain(`requires[1]: bundle "${TYPO}" is not the hid of a bundle`);
                expect(entry.message).toContain('requires[2]: unknown key "version"');
                // The document needs no write, so no write waits.
                expect(entry.message).not.toContain(WAITS);
            });

            it("takes a bundle that needs itself for a broken list too", async () => {
                configurationServiceMock.mockImplementationOnce(async () => ([{ ...bundles[0], requires: [{ bundle: FOO }] }, bundles[1]]));
                const bundleService = BundleService.getInstance();
                await bundleService.init();

                expect(bundleService.getBundleById(FOO).values).toStrictEqual(bundles[0]);
                expect(configurationDAOMock).not.toHaveBeenCalled();
                expect(log).toHaveBeenCalledTimes(1);
                expect(log.mock.calls[0][0].message).toContain("requires[0] names the unit itself");
            });

            it("does not write a generated hid back while the list is broken, and says so", async () => {
                configurationServiceMock.mockImplementationOnce(async () => ([{ type: "bundle", name: "bundleFoo", label: "Bundle Foo", requires: broken }]));
                const bundleService = BundleService.getInstance();
                await bundleService.init();

                const loaded = bundleService.getBundleByName("bundleFoo");
                expect(loaded._hid.toString()).toMatch(/^Bundle\.[0-9a-f]{24}$/);
                expect(Object.keys(loaded.values)).not.toContain("requires");
                // A write would store the document without the list. So nothing is written.
                expect(configurationDAOMock).not.toHaveBeenCalled();
                expect(log).toHaveBeenCalledTimes(1);
                expect(log.mock.calls[0][0].message).toContain(WAITS);
            });

            it("does not write the yml back for a key the schema drops while the list is broken, and says so", async () => {
                // The schema knows no `color`, so a load writes such a yml back without it.
                configurationServiceMock.mockImplementationOnce(async () => ([{ ...bundles[0], color: "#3366ff", requires: broken }]));
                const bundleService = BundleService.getInstance();
                await bundleService.init();

                expect(bundleService.getBundleById(FOO).values).toStrictEqual(bundles[0]);
                expect(configurationDAOMock).not.toHaveBeenCalled();
                expect(log).toHaveBeenCalledTimes(1);
                expect(log.mock.calls[0][0].message).toContain(WAITS);
            });

            it("writes the same document back when its list is good: the write waits only for the broken list", async () => {
                configurationServiceMock.mockImplementationOnce(async () => ([{ ...bundles[0], color: "#3366ff", requires }]));
                const bundleService = BundleService.getInstance();
                await bundleService.init();

                expect(configurationDAOMock).toHaveBeenCalledTimes(1);
                expect(configurationDAOMock.mock.calls[0][0]).toStrictEqual({ ...bundles[0], requires });
                expect(log).not.toHaveBeenCalled();
            });

            it("writes the yml back with the next load after the list is repaired", async () => {
                const document: IBundle = { type: "bundle", name: "bundleFoo", label: "Bundle Foo" };
                configurationServiceMock.mockImplementationOnce(async () => ([{ ...document, requires: broken }]));
                const bundleService = BundleService.getInstance();
                await bundleService.init();
                expect(configurationDAOMock).not.toHaveBeenCalled();

                configurationServiceMock.mockImplementationOnce(async () => ([{ ...document, requires }]));
                await bundleService.reload();

                const loaded = bundleService.getBundleByName("bundleFoo");
                expect(loaded.values.requires).toStrictEqual(requires);
                expect(configurationDAOMock).toHaveBeenCalledTimes(1);
                expect(configurationDAOMock.mock.calls[0][0]).toStrictEqual({ ...document, _hid: loaded._hid.toString(), requires });
                // Only the load of the broken list was reported.
                expect(log).toHaveBeenCalledTimes(1);
            });

            it("still leaves out a bundle whose document does not build for another reason, and reports no list", async () => {
                configurationServiceMock.mockImplementationOnce(async () => ([
                    bundles[1],
                    // No label: these two do not build, with or without a list.
                    { _hid: THIRD, type: "bundle", name: "bundleBaz" },
                    { _hid: FOO, type: "bundle", name: "bundleFoo", requires: broken },
                ]));
                const bundleService = BundleService.getInstance();
                await bundleService.init();

                expect(bundleService.getBundles().data.map((bundle) => bundle.name)).toEqual(["bundleBar"]);
                expect(bundleService.getBundleById(FOO)).toBeUndefined();
                expect(configurationDAOMock).not.toHaveBeenCalled();
                // The load reports each document it leaves out, once (setConfiguration). The entry
                // about the list speaks of a loaded bundle only, so there is none.
                const messages = log.mock.calls.map(([entry]) => entry.message);
                expect(messages).toHaveLength(2);
                expect(messages[0]).toContain('The bundle "bundleBaz" is not loaded');
                expect(messages[1]).toContain('The bundle "bundleFoo" is not loaded');
                expect(messages.filter((message) => message.includes("requires list"))).toEqual([]);
            });

            it("is still refused in a delivery, which builds through the schema", async () => {
                // The delivery asks for the installed documents, and this spec loads no tree.
                const installed = jest.spyOn(ConfigurationDAO.getInstance(), "getAll").mockResolvedValue([]);
                try {
                    const delivery = validateAppConfigurations([{ ...bundles[0], requires: broken }], FOO);
                    await expect(delivery).rejects.toThrow('requires[0]: bundle "bundleBar" is not the hid of a bundle');
                } finally {
                    installed.mockRestore();
                }
            });
        });

        it.each([
            ["another list", [{ bundle: THIRD }]],
            ["an empty list", []],
            ["null", null],
        ])("leaves the stored list alone when an update sends %s", async (_what, sent) => {
            configurationServiceMock.mockImplementationOnce(async () => (withRequires));
            const bundleService = BundleService.getInstance();
            await bundleService.init();

            const updated = await bundleService.updateBundle(FOO, { type: "bundle", name: "bundleFoo", label: "Foo renamed", requires: sent });

            expect(updated.label).toBe("Foo renamed");
            expect(updated.values.requires).toStrictEqual(requires);
            expect(bundleService.getBundleById(FOO).values.requires).toStrictEqual(requires);
            expect(lastParams()).toMatchObject({ name: "bundleFoo", label: "Foo renamed", _hid: FOO });
            expect(Object.keys(lastParams())).not.toContain("requires");
        });

        it("gives a new bundle no list, also when the create sends one", async () => {
            const bundleService = BundleService.getInstance();
            await bundleService.init();

            const created = await bundleService.createBundle({ type: "bundle", name: "parcels", label: "Parcels", requires: [{ bundle: BAR }] });

            expect(Object.keys(created.values)).not.toContain("requires");
            expect(Object.keys(bundleService.getBundleByName("parcels").values)).not.toContain("requires");
            expect(lastParams()).toMatchObject({ name: "parcels", label: "Parcels" });
            expect(Object.keys(lastParams())).not.toContain("requires");
        });
    });
});