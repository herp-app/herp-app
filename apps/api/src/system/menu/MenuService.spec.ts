import { jest } from '@jest/globals';
import ConfigurationDAO from "../configurations/ConfigurationDAO.js";
import ConfigurationService from "../configurations/ConfigurationService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import Menu, { type IMenu } from "./Menu.js";
import MenuService from "./MenuService.js";
import _ from 'lodash';
import TestSetup from "../../../test/TestSetup.js";
import BundleService from "../bundles/BundleService.js";
import MigrationService from "../migrations/MigrationService.js";

// @ts-ignore
MenuService.getInstance = jest.fn().mockImplementation(() => { return new MenuService(); });

// @ts-ignore
BundleService.getInstance = jest.fn().mockImplementation(() => ({
    getBundleById: jest.fn().mockReturnValue({ name: "myBundle" }),
    init: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
}));

// @ts-ignore
MigrationService.getInstance = jest.fn().mockImplementation(() => ({
    createAndApplyMigration: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
}));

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