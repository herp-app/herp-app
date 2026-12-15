import { jest } from '@jest/globals';
import type { IMenu } from "../system/menu/Menu.js";
import ValidationError from "../system/schemas/ValidationError.js";
import MenuResolver from "./MenuResolver.js";
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import ConfigurationGenerator from "../../test/ConfigurationGenerator.js";
import MenuService from "../system/menu/MenuService.js";
import SocketService from "../api/websocket/SocketService.js";
import ViewService from "../system/views/ViewService.js";
import FormService from "../system/forms/FormService.js";
import type { IEntity } from "../system/entities/Entity.js";
import type { IBundle } from "../system/bundles/Bundle.js";
import type { IForm } from "../system/forms/Form.js";
import type { IView } from "../system/views/View.js";
import HerpId from "../system/utils/idProvider/IdProvider.js";
import { allReferenceValuesToString, getHid } from "../system/utils/helper.js";
import PermissionError from "../system/permissions/PermissionError.js";
import systemDashboardConfiguration from "../system/coreUpdate/systemDashboardConfiguration.js";
import { SYSTEM_MENU_HID } from "herp-types";
import type User from "../system/user/User.js";

/**
 * @file Tests of the MenuResolver: listing and reading menus behind the Menu permission, hiding
 * menus whose link, form or view records the user may not use (a group keeps its entries and only
 * loses its link), and creating, updating and deleting menus. The
 * admin root menu follows the admin area switch (administrator or the `Special` flag
 * `ui, adminArea`), while the System manager menu keeps the `System` read permission.
 */

// @ts-ignore
SocketService.getInstance = jest.fn().mockImplementation(() => { 
    return {getNamespace: () => ({emit: () => {}})}; 
});

describe("Test MenuResolver", () => {

    const test = new TestSetup();

    let bundle: IBundle;
    let entity: IEntity;
    let menu: IMenu;
    let form: IForm;
    let formMenu: IMenu;
    // Menus that open a view on `entity`, in a bundle of their own so the counts of the other
    // tests stay as they are.
    let viewBundle: IBundle;
    let view: IView;
    let viewLeafMenu: IMenu;
    let viewGroupMenu: IMenu;
    let viewGroupEntry: IMenu;
    let viewRouteMenu: IMenu;
    let viewRouteChild: IMenu;

    beforeAll(async () => {
        bundle = ConfigurationGenerator.bundles.bundle({name: "myMenu"});
        entity = ConfigurationGenerator.entities.entity({bundle: bundle._hid.toString()});
        menu = ConfigurationGenerator.menus.menu(entity._hid.toString(), {bundle: bundle._hid.toString()});
        // A create-form for the entity, plus a menu that opens it via `link` —
        // the shape whose visibility must follow the content `create` permission.
        form = {
            _hid: new HerpId("Form").toString(),
            type: "form",
            name: "myMenuForm",
            bundle: bundle._hid.toString(),
            label: "My Menu Form",
            entity: entity._hid.toString(),
            layouts: [],
        };
        formMenu = ConfigurationGenerator.menus.menu(form._hid.toString(), {bundle: bundle._hid.toString(), name: "formAdd"});
        test.addConfiguration(bundle);
        test.addConfiguration(entity);
        test.addConfiguration(menu);
        test.addConfiguration(form);
        test.addConfiguration(formMenu);

        viewBundle = ConfigurationGenerator.bundles.bundle({name: "myMenuViews"});
        view = {
            _hid: new HerpId("View").toString(),
            type: "view",
            name: "myMenuView",
            bundle: bundle._hid.toString(),
            label: "My Menu View",
            entity: entity._hid.toString(),
            // A table needs a column, else the view does not load. createdAt is on every entity.
            viewType: { table: { columns: [{ sortable: true, field: "Field__date.6075958f7f15687dd627c75e" }] } },
        } as unknown as IView;
        const viewMenuOf = (name: string): IMenu => ConfigurationGenerator.menus.menu(view._hid.toString(), {bundle: viewBundle._hid.toString(), name});
        const childOf = (parent: IMenu, name: string, hiddenInLeftSidebar?: boolean): IMenu => ({
            _hid: new HerpId("Menu").toString(),
            type: "menu",
            bundle: viewBundle._hid.toString(),
            label: name,
            name,
            parent: parent._hid.toString(),
            action: {},
            ...(hiddenInLeftSidebar ? { hiddenInLeftSidebar } : {}),
        } as IMenu);
        // A plain entry, a group with an entry of its own below it, and an entry whose only
        // child is a hidden route menu (like the "show" of a list).
        viewLeafMenu = viewMenuOf("viewLeaf");
        viewGroupMenu = viewMenuOf("viewGroup");
        viewGroupEntry = childOf(viewGroupMenu, "viewGroupEntry");
        viewRouteMenu = viewMenuOf("viewRoute");
        viewRouteChild = childOf(viewRouteMenu, "viewRouteChild", true);
        test.addConfiguration(viewBundle);
        test.addConfiguration(view);
        test.addConfiguration(viewLeafMenu);
        test.addConfiguration(viewGroupMenu);
        test.addConfiguration(viewGroupEntry);
        test.addConfiguration(viewRouteMenu);
        test.addConfiguration(viewRouteChild);

        test.spy(SocketService.getInstance(), "getNamespace").mockImplementation(() => ({
            sendEvent: jest.fn(),
        }));

        // The System manager menu must be registered before SystemConfigurationService.init(),
        // the same rule bootstrap follows.
        systemDashboardConfiguration();
        
        await test.beforeAll();
        await MenuService.getInstance().init();
        await ViewService.getInstance().init();
        await FormService.getInstance().init();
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
        expect(MenuResolver.getInstance()).toBeInstanceOf(MenuResolver);
    });

    describe("getMenus", () => {

        it("should get all Menus with permission", async () => {
            const user = test.createUser(ContentGenerator.users.user());
            const menusList = await MenuResolver.getInstance().getMenus({user});
            expect(menusList.length).toBeGreaterThan(0);
        });
    
    
        it("should get no Menus without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Menu", ["read"], {type: "disallow"}),
            ]));

            expect.assertions(1);
            try {
                await MenuResolver.getInstance().getMenus({user});
            } catch (e) {
                expect(e).toBeInstanceOf(Error);
            }
        });

        
        it("should not get Menus without link permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Menu", ["all"]),
                ContentGenerator.users.permission(`Entity`, ["read"], {type: "disallow"}),
            ]));

            const user2 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Menu", ["all"]),
                ContentGenerator.users.permission("Entity", ["all"]),
            ]));

            const menusUser1 = await MenuResolver.getInstance().getMenus({user, filter: {fields: {bundle: {"$eq": menu.bundle}}}});
            const menusUser2 = await MenuResolver.getInstance().getMenus({user: user2, filter: {fields: {bundle: {"$eq": menu.bundle}}}});
            expect(menusUser1.data).toHaveLength(0);
            expect(menusUser2.data).toHaveLength(1);
        });


        it("drops a link->Form (create) menu when the user lacks create on the form's entity", async () => {
            // Both users can read menus/entities; only the difference in the
            // content permission (read vs. all) decides whether the create-form
            // menu is offered.
            const denied = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Menu", ["read"]),
                ContentGenerator.users.permission("Entity", ["all"]),
                ContentGenerator.users.permission("Form", ["all"]),
                ContentGenerator.users.permission("Content", ["read"]),
            ]));
            const allowed = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Menu", ["read"]),
                ContentGenerator.users.permission("Entity", ["all"]),
                ContentGenerator.users.permission("Form", ["all"]),
                ContentGenerator.users.permission("Content", ["all"]),
            ]));

            const formMenuHid = formMenu._hid.toString();
            const deniedMenus = await MenuResolver.getInstance().getMenus({user: denied, filter: {fields: {bundle: {"$eq": formMenu.bundle}}}});
            const allowedMenus = await MenuResolver.getInstance().getMenus({user: allowed, filter: {fields: {bundle: {"$eq": formMenu.bundle}}}});

            expect(deniedMenus.data.find(m => m._hid?.toString() === formMenuHid)).toBeUndefined();
            expect(allowedMenus.data.find(m => m._hid?.toString() === formMenuHid)).toBeDefined();
        });
    });


    describe("menus that open a view", () => {
        // Both may read menus, views and entities. Only the reader may read the records behind
        // the view, which the view read itself demands (ViewResolver.getViewById).
        const createUserOf = (contentRead: boolean): User => test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Menu", ["read"]),
            ContentGenerator.users.permission("View", ["read"]),
            ContentGenerator.users.permission("Entity", ["read"]),
            ...(contentRead ? [ContentGenerator.users.permission("Content", ["read"])] : []),
        ]));
        const listFor = async (user: User): Promise<Array<Partial<IMenu>>> =>
            (await MenuResolver.getInstance().getMenus({user, filter: {fields: {bundle: {"$eq": viewBundle._hid.toString()}}}})).data;
        const find = (menus: Array<Partial<IMenu>>, target: IMenu) => menus.find((m) => m._hid?.toString() === target._hid.toString());

        it("offers a menu that opens a view only to a user who may read the view's records", async () => {
            const reader = createUserOf(true);
            const nonReader = createUserOf(false);

            expect(find(await listFor(reader), viewLeafMenu)).toBeDefined();
            expect(await MenuResolver.getInstance().getMenuById(viewLeafMenu._hid.toString(), reader)).toBeDefined();

            expect(find(await listFor(nonReader), viewLeafMenu)).toBeUndefined();
            expect(await MenuResolver.getInstance().getMenuById(viewLeafMenu._hid.toString(), nonReader)).toBeUndefined();
        });

        it("keeps a group whose own view the user may not read, without its link, so the entries below stay reachable", async () => {
            const reader = createUserOf(true);
            const nonReader = createUserOf(false);

            expect(getHid(find(await listFor(reader), viewGroupMenu)?.action?.link)).toBe(view._hid.toString());

            const menus = await listFor(nonReader);
            const group = find(menus, viewGroupMenu);
            expect(group).toBeDefined();
            expect(group?.action?.link).toBeUndefined();
            expect(find(menus, viewGroupEntry)).toBeDefined();

            const byId = await MenuResolver.getInstance().getMenuById(viewGroupMenu._hid.toString(), nonReader);
            expect(byId).toBeDefined();
            expect(byId?.action?.link).toBeUndefined();
        });

        it("drops a menu whose only children are hidden route menus, like a list with its show menu", async () => {
            const nonReader = createUserOf(false);
            expect(find(await listFor(nonReader), viewRouteMenu)).toBeUndefined();
            expect(await MenuResolver.getInstance().getMenuById(viewRouteMenu._hid.toString(), nonReader)).toBeUndefined();
        });
    });


    describe("system dashboard menus", () => {
        const adminMenuHid = "Menu.611b822edddd2e37591acf25";

        const menuReaders = () => [
            ContentGenerator.users.permission("Menu", ["read"]),
            ContentGenerator.users.permission("Dashboard", ["read"]),
        ];
        const createAdmin = (): User => test.createUser(ContentGenerator.users.user());
        const createFlagHolder = (): User => test.createUser(ContentGenerator.users.user([
            ...menuReaders(),
            ContentGenerator.users.permission("Special", ["read"], {fields: ["ui", "adminArea"]}),
        ]));
        const createSystemReader = (): User => test.createUser(ContentGenerator.users.user([
            ...menuReaders(),
            ContentGenerator.users.permission("System", ["read"]),
        ]));
        const createNeither = (): User => test.createUser(ContentGenerator.users.user(menuReaders()));

        const offers = async (user: User, hid: string): Promise<boolean> => {
            const list = await MenuResolver.getInstance().getMenus({user});
            return list.data.some((m) => m._hid?.toString() === hid);
        };

        it("offers the Admin menu to an administrator and a holder of the admin area flag", async () => {
            for (const user of [createAdmin(), createFlagHolder()]) {
                expect(await offers(user, adminMenuHid)).toBe(true);
                expect(await MenuResolver.getInstance().getMenuById(adminMenuHid, user)).toBeDefined();
            }
        });

        it("hides the Admin menu from a user who is neither, even with System read", async () => {
            for (const user of [createNeither(), createSystemReader()]) {
                expect(await offers(user, adminMenuHid)).toBe(false);
                expect(await MenuResolver.getInstance().getMenuById(adminMenuHid, user)).toBeUndefined();
            }
        });

        it("keeps the System manager menu on the System read permission", async () => {
            for (const user of [createAdmin(), createSystemReader()]) {
                expect(await offers(user, SYSTEM_MENU_HID)).toBe(true);
                expect(await MenuResolver.getInstance().getMenuById(SYSTEM_MENU_HID, user)).toBeDefined();
            }
            for (const user of [createNeither(), createFlagHolder()]) {
                expect(await offers(user, SYSTEM_MENU_HID)).toBe(false);
                expect(await MenuResolver.getInstance().getMenuById(SYSTEM_MENU_HID, user)).toBeUndefined();
            }
        });
    });

    describe("getMenu by ID", () => {
        it("should get a Menu with permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Menu", ["read"]),
                ContentGenerator.users.permission("Entity", ["all"]),
            ]));
            const fetchedMenu = await MenuResolver.getInstance().getMenuById(menu._hid.toString(), user);
            expect(fetchedMenu.name).toBe(menu.name);
        });
    

        it("should get no Menus without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Content__system__users", ["read"]),
            ]));

            expect.assertions(1);
            try {
                await MenuResolver.getInstance().getMenuById(menu._hid.toString(), user);
            } catch (e) {
                expect(e).toBeInstanceOf(PermissionError);
            }
        });


        it("should not get a not existing Menu", async () => {
            const user = test.createUser(ContentGenerator.users.user());
            const fetchedMenu = await MenuResolver.getInstance().getMenuById("Menu.5e464570b8bb5fe826741c97", user);
            expect(fetchedMenu).toBeUndefined();
        });

        it("should not get a Menu without link permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Menu", ["all"]),
                ContentGenerator.users.permission(`Entity`, ["read"], {type: "disallow"}),
            ]));

            const user2 = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Menu", ["all"]),
                ContentGenerator.users.permission("Entity", ["all"]),
            ]));

            const menusUser1 = await MenuResolver.getInstance().getMenuById(menu._hid.toString(), user);
            const menusUser2 = await MenuResolver.getInstance().getMenuById(menu._hid.toString(), user2);
            expect(menusUser1).toBeUndefined();
            expect(menusUser2).toBeDefined();
        });
    });

    describe("createMenu", () => {

        it("should create a Menu", async () => {
            const user = test.createUser(ContentGenerator.users.user());

            const newMenu: IMenu = {
                name: "my_one",
                label: "My Menu",
                type: "menu",
                bundle: bundle._hid.toString(),
                action: {
                    link: entity._hid.toString(),
                },
            };
    
            const createdMenu = await MenuResolver.getInstance().createMenu(newMenu, user);

            // persisted entities normalize `fields` to hid strings
            const expectedLink = JSON.parse(JSON.stringify(entity));
            for (const fieldName of Object.keys(expectedLink.fields)) {
                const field = expectedLink.fields[fieldName];
                if (field && typeof field === "object" && field._hid) {
                    expectedLink.fields[fieldName] = field._hid;
                }
            }

            expect(allReferenceValuesToString(createdMenu)).toMatchObject({...newMenu, action: { link: expectedLink }});
        });


        it("should create a partial Menu with permissions", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Menu", ["create"], {type: "disallow", fields: ["description"]}),
                ContentGenerator.users.permission("Menu", ["all"]),
                ContentGenerator.users.permission("Bundle", ["all"]),
            ]));

            
            const newMenu: IMenu = {
                name: "my2",
                label: "My Menu",
                type: "menu",
                //@ts-expect-error
                description: "my description witch should be cleared",
                bundle: bundle._hid.toString(),
                action: {
                    link: entity._hid.toString(),
                },
            };
    
            const createdMenu = await MenuResolver.getInstance().createMenu(newMenu, user);
    
            expect(createdMenu["name"]).toBe("my2");
            expect(createdMenu["label"]).toBe("My Menu");
            expect(createdMenu["description"]).toBeUndefined();
        });
      
      
        it("should not create a menu with a required field without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Menu", ["all"]),
                ContentGenerator.users.permission("Menu", ["all"], {type: "disallow", fields: ["name"]}),
            ]));

            const newMenu: IMenu = {
                name: "my",
                label: "My Menu",
                type: "menu",
                bundle: bundle._hid.toString(),
                action: {
                    link: entity._hid.toString(),
                },
            };
    
            expect.assertions(1);

            try {
                await MenuResolver.getInstance().createMenu(newMenu, user);
            } catch (e) {
                expect(e instanceof ValidationError).toBeTruthy();
            }
        });
        
    });



    describe("updateMenu", () => {

        it("should update a Menu", async () => {
            const user = test.createUser(ContentGenerator.users.user());

            const newMenu: IMenu = {
                name: "test",
                label: "My Menu",
                type: "menu",
                bundle: bundle._hid.toString(),
                action: {
                    link: entity._hid.toString(),
                },
            };

            const updatedMenu = await MenuResolver.getInstance().updateMenu(menu._hid.toString(), newMenu, user);
    
            expect(updatedMenu.label).toEqual(newMenu.label);
            expect(updatedMenu.bundle.toString()).toEqual(bundle._hid.toString());
            expect(updatedMenu.name).toEqual(menu.name);
        });


        it("should update a partial Menu with permissions", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Menu", ["update"], {type: "disallow", fields: ["label"]}),
                ContentGenerator.users.permission("Menu", ["all"]),
            ]));

            const newMenu: Partial<IMenu> = {
                label: "My new Menu",
                tooltip: "my description",
            };
    
            const updatedMenu = await MenuResolver.getInstance().updateMenu(menu._hid.toString(), newMenu, user);
            expect(updatedMenu.name).toBeDefined();
            expect(updatedMenu.label).toBe("My Menu");
            expect(updatedMenu.tooltip).toBe("my description");
        });
      
      
        it("should update a menu with a required field without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Menu", ["all"], {type: "disallow", fields: ["name"]}),
                ContentGenerator.users.permission("Menu", ["all"]),
            ]));

            const newMenu: IMenu = {
                name: "my",
                label: "My new Menu",
                type: "menu",
                bundle: bundle._hid.toString(),
                action: {
                    link: entity._hid.toString(),
                },
            };
    
            const updatedMenu = await MenuResolver.getInstance().updateMenu(menu._hid.toString(), newMenu, user);
            expect(updatedMenu.name).toBeUndefined();
            expect(updatedMenu.label).toBe("My new Menu");
        });
        
    });
    

});