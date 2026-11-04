import { jest } from '@jest/globals';
import ConfigurationDAO from "../configurations/ConfigurationDAO.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import Menu, { type IMenu } from "./Menu.js";
import MenuService from "./MenuService.js";
import _ from 'lodash';
import TestSetup from "../../../test/TestSetup.js";
import { menuParamsWithPrefill } from "../../../test/configTypes/legacyDescriptors.js";
import BundleService from "../bundles/BundleService.js";
import MigrationService from "../migrations/MigrationService.js";

/**
 * @file MenuService: loads the menus of the configuration (a later document of the same name and
 * bundle wins), answers them by hid, creates and updates them, and builds the `ensureMenu` params
 * of a create and an update through the registered Menu descriptor (ConfigTypeRegistry.toParams) —
 * the object its former hand-written builder built, key order included, and the prefill besides
 * (menuParamsWithPrefill): as set, as changed, as stored when an update does not send it, and as the
 * empty list a designer empties it to, which deletes the key in the yml.
 */

type MigrationCall = Parameters<MigrationService["createAndApplyMigration"]>;

/** The one MigrationService stand-in: a test reads the operations a save handed it. */
const migration = { createAndApplyMigration: jest.fn<(...args: MigrationCall) => Promise<void>>().mockResolvedValue(undefined) };

// @ts-ignore
MenuService.getInstance = jest.fn().mockImplementation(() => { return new MenuService(); });

// @ts-ignore
BundleService.getInstance = jest.fn().mockImplementation(() => ({
    getBundleById: jest.fn().mockReturnValue({ name: "myBundle" }),
    init: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
}));

// @ts-ignore
MigrationService.getInstance = jest.fn().mockImplementation(() => migration);

describe("Menu App Tests", () => {

    const test = new TestSetup();

    const menus: Array<IMenu> = [
        {
            _hid: "Menu.5e464570b8bb5fe826741c97",
            label: "Menu Foo",
            name: "foo",
            type: "menu",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            action: {
                link: "Entity.5e464570b8bb5fe826741c97",
            }
        },
        {
            _hid: "Menu.5e46457051e6aab371ec6667",
            label: "Test2",
            name: "test2",
            type: "menu",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            action: {
                link: "Entity.5e464570b8bb5fe826741c97",
            }
        },
    ];

    const configurationServiceMock = jest.spyOn(ConfigurationService.getInstance(), "getConfigurationsByType");
    // Disable system configurations for this tests
    const systemConfigurationServiceMock = jest.spyOn(SystemConfigurationService.getInstance(), "getConfigurationsByType");
    const configurationDAOMock = jest.spyOn(ConfigurationDAO.getInstance(), "set"); 

    beforeAll(async () => {
        await test.beforeAll();
    });

    beforeEach(async () => {
        await test.beforeEach();
        systemConfigurationServiceMock.mockImplementation(() => ([]));
        configurationServiceMock.mockImplementation(async () => (menus));
        configurationDAOMock.mockImplementation(async item => {});
    });

    afterEach(async () => {
        await test.afterEach();
        systemConfigurationServiceMock.mockClear();
        configurationServiceMock.mockClear();
        configurationDAOMock.mockClear();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    it('smoke test', () => {
        expect(MenuService.getInstance()).toBeInstanceOf(MenuService);
    });

    it("should load all menus", async () => {
        const menuService = MenuService.getInstance();
        await menuService.init();

        expect(menuService.getMenus()).toHaveLength(2);
        expect(menuService.getMenus().data[0]).toBeInstanceOf(Menu);
        expect(menuService.getMenus().data[0].name).toEqual(menus[0].name);
    });


    it("should load all menus and save menus without _hid", async () => {

        let myMenus = _.cloneDeep(menus);
        delete myMenus[0]._hid;
        delete myMenus[1]._hid;

        configurationServiceMock.mockImplementationOnce(async () => (myMenus));
        const menuService = MenuService.getInstance();
        await menuService.init();

        expect(menuService.getMenus()).toHaveLength(2);
        expect(menuService.getMenus().data[0]).toBeInstanceOf(Menu);
        expect(menuService.getMenus().data[0].label).toEqual("Menu Foo");
        expect(configurationDAOMock).toHaveBeenCalledTimes(2);
    });


    it("should update a menu duplicate", async () => {
        configurationServiceMock.mockImplementationOnce(async () => ([
            menus[0],
            {
                ...menus[0],
                label: "Menu Foobar",
                tooltip: "Have a drink at foo bar",
            }
        ]));
        const menuService = MenuService.getInstance();
        await menuService.init();

        expect(menuService.getMenus()).toHaveLength(1);
        expect(menuService.getMenus().data[0].label).toEqual("Menu Foobar");
        expect(menuService.getMenus().data[0].tooltip).toEqual("Have a drink at foo bar");
    });



    it("should return all menus", async () => {
        const menuService = MenuService.getInstance();
        await menuService.init();

        expect(menuService.getMenus()).toHaveLength(2);
    });


    it("should return a specific menu", async () => {
        const menuService = MenuService.getInstance();
        await menuService.init();
        const menu = menuService.getMenuById("Menu.5e464570b8bb5fe826741c97");
        expect(menu.name).toBe("foo");
    });

    it("should return undefined of a not existing specific menu", async () => {
        const menuService = MenuService.getInstance();
        await menuService.init();
        const menu = menuService.getMenuById("BaseCollection.5e464570b8bb5fe826741c97");
        expect(menu).toBeUndefined();
    });



    it("should create an menu", async () => {
        const menuService = MenuService.getInstance();
        await menuService.init();

        const newMenu = await menuService.createMenu({
            label: "Foo2",
            name: "foo2",
            type: "menu",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            action: {
                link: "Entity.5e464570b8bb5fe826741c97",
            }
        });

        expect(newMenu.name).toBe("foo2");
        expect(newMenu).toHaveProperty("_hid");
        expect(menuService.getMenus()).toHaveLength(3);
        expect(menuService.getMenus().data[2].label).toEqual("Foo2");
    });

    it("should not create an existing menu", async () => {
        const menuService = MenuService.getInstance();
        await menuService.init();

        expect.assertions(1);

        try {
            await menuService.createMenu({
                label: "Foo",
                name: "foo",
                type: "menu",
                bundle: "myMenu",
                action: {
                    link: "Entity.5e464570b8bb5fe826741c97",
                }
            });
        } catch (e) {
            expect(e instanceof Error).toBeTruthy();
        }
    });



    it("should update a menu", async () => {
        const menuService = MenuService.getInstance();
        await menuService.init();

        const newMenu = await menuService.updateMenu(
            "Menu.5e46457051e6aab371ec6667", 
            {
                label: "BarBar",
                name: "menuBar",
                type: "menu",
                bundle: "myMenu",
                action: {
                    link: "Entity.5e464570b8bb5fe826741c97",
                }
            }
        );

        expect(newMenu.label).toBe("BarBar");
        expect(newMenu).toHaveProperty("_hid");
        expect(menuService.getMenus()).toHaveLength(2);
        expect(menuService.getMenus().data[1].label).toEqual("BarBar");
    });

    // The params of the one operation the last save handed MigrationService.
    const lastParams = () => {
        const calls = migration.createAndApplyMigration.mock.calls;
        return calls[calls.length - 1][3][0].params;
    };

    it("a create and an update hand the migration the params the former builder built with the prefill, key order included", async () => {
        const menuService = MenuService.getInstance();
        await menuService.init();

        const created = await menuService.createMenu({
            label: "Parcels",
            name: "parcels",
            type: "menu",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            tabLabel: "All parcels",
            icon: "local_shipping",
            weight: 3,
            action: {
                link: "Entity.5e464570b8bb5fe826741c97",
            },
            hiddenInLeftSidebar: true,
            tooltip: "Every parcel",
        });
        const createParams = lastParams();
        expect(Object.entries(createParams)).toEqual(Object.entries(menuParamsWithPrefill(created.values, "myBundle")));
        expect(createParams).toStrictEqual(menuParamsWithPrefill(created.values, "myBundle"));
        expect(createParams).toMatchObject({ bundle: "myBundle", tabLabel: "All parcels", weight: 3, hiddenInLeftSidebar: true });

        const updated = await menuService.updateMenu(created._hid.toString(), {
            label: "Open parcels",
            name: "parcels",
            type: "menu",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            parent: "Menu.5e464570b8bb5fe826741c97",
            action: {
                edit: "Form.5e464570b8bb5fe826741c97",
            },
        });
        const updateParams = lastParams();
        expect(Object.entries(updateParams)).toEqual(Object.entries(menuParamsWithPrefill(updated.values, "myBundle")));
        expect(updateParams).toStrictEqual(menuParamsWithPrefill(updated.values, "myBundle"));
        expect(updateParams).toMatchObject({ label: "Open parcels", parent: "Menu.5e464570b8bb5fe826741c97" });
    });

    it("a designer's prefill reaches the params: set on a create, changed and emptied on an update, as stored when an update does not send it", async () => {
        const menuService = MenuService.getInstance();
        await menuService.init();
        const menu: IMenu = {
            label: "Parcels",
            name: "parcels",
            type: "menu",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            action: {
                link: "Form.5e464570b8bb5fe826741c97",
            },
        };
        const prefill = [{ field: "customer", source: "{{contentId}}" }];

        const created = await menuService.createMenu({ ...menu, prefill });
        expect(lastParams().prefill).toEqual(prefill);

        const changed = [{ field: "customer", source: "{{values.customer}}" }];
        await menuService.updateMenu(created._hid.toString(), { ...menu, prefill: changed });
        expect(lastParams().prefill).toEqual(changed);

        await menuService.updateMenu(created._hid.toString(), menu);
        expect(lastParams().prefill).toEqual(changed);

        await menuService.updateMenu(created._hid.toString(), { ...menu, prefill: [] });
        expect(lastParams().prefill).toEqual([]);
    });

    it("should not update a not existing menu", async () => {
        const menuService = MenuService.getInstance();
        await menuService.init();

        expect.assertions(1);

        try {
            await menuService.updateMenu(
                "Menu.5e46457051e6aab371ec6688",
                {
                    label: "Foo",
                    name: "menuFoo",
                    type: "menu",
                    bundle: "myMenu",
                    action: {
                        link: "Entity.5e464570b8bb5fe826741c97",
                    }
                }
            );
        } catch (e) {
            expect(e instanceof Error).toBeTruthy();
        }
    });
    
    
});