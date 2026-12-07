import type { IView } from "../system/views/View.js";
import ValidationError from "../system/schemas/ValidationError.js";
import ViewResolver from "./ViewResolver.js";
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import ConfigurationGenerator from "../../test/ConfigurationGenerator.js";
import ViewService from "../system/views/ViewService.js";
import LayoutService from "../system/layout/LayoutService.js";
import MenuService from "../system/menu/MenuService.js";
import FormService from "../system/forms/FormService.js";
import type { IEntity } from "../system/entities/Entity.js";
import type { IBundle } from "../system/bundles/Bundle.js";
import FieldWidgetService from "../system/fieldWidgets/FieldWidgetService.js";
import DynamicFilterSchemaService from "../system/filters/DynamicFilterSchemaService.js";
import SystemConfigurationService from "../system/configurations/SystemConfigurationService.js";

/**
 * @file Specs of ViewResolver: reading, creating and updating views with their permissions. A view
 * read also caches the dynamic filter entries of its entity, and that cache is keyed by the bundle
 * name, never by the bundle hid the view config carries. A table view gets the display widgets of
 * its columns populated.
 */

describe("Test ViewResolver", () => {

    const test = new TestSetup();

    let bundle: IBundle;
    let entity: IEntity;
    let view: IView;
    beforeAll(async () => {
        bundle = ConfigurationGenerator.bundles.bundle();
        entity = ConfigurationGenerator.entities.entity();
        test.addConfiguration(bundle);
        test.addConfiguration(entity);

        await test.beforeAll();

        view = ConfigurationGenerator.views.userTable();
        test.configurations.push(view);

        await LayoutService.getInstance().init();
        await MenuService.getInstance().init();
        await FormService.getInstance().init();
        await ViewService.getInstance().init();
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
        expect(ViewResolver.getInstance()).toBeInstanceOf(ViewResolver);
    });

    describe("getViews", () => {

        it("should get all Views with permission", async () => {
            const user = test.createUser(ContentGenerator.users.user());
            const viewsList = await ViewResolver.getInstance().getViews({user});
            expect(viewsList.length).toBeGreaterThan(0);
        });
    
    
        it("should get no Views without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("View", ["read"], {type: "disallow"}),
            ]));
            expect.assertions(1);
            try {
                await ViewResolver.getInstance().getViews({user});
            } catch (e) {
                expect(e).toBeInstanceOf(Error);
            }
        });
    });


    describe("getView by ID", () => {
        it("should get a View with permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("View", ["read"]),
                ContentGenerator.users.permission("Entity", ["read"]),
                ContentGenerator.users.permission("Bundle", ["read"]),
                ContentGenerator.users.permission("Field", ["read"]),
                ContentGenerator.users.permission("FieldWidget", ["read"]),
                ContentGenerator.users.permission("FieldWidgetType", ["read"]),
                // Reading a view now also requires read on its entity's content.
                ContentGenerator.users.permission("Content", ["read"]),
            ]));
            const fetchedView = await ViewResolver.getInstance().getViewById(view._hid.toString(), user);
            expect(fetchedView.name).toBe(view.name);
        });
    

        it("should get no Views without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("View", ["read"], {type: "disallow"}),
            ]));
            expect.assertions(1);
            try {
                await ViewResolver.getInstance().getViewById(view._hid.toString(), user);
            } catch (e) {
                expect(e).toBeInstanceOf(Error);
            }
        });


        it("caches the dynamic filter entries under the bundle name, not the bundle hid of the view's entity", async () => {
            const aggregate = test.spy(DynamicFilterSchemaService.getInstance(), "getAggregateEntries");
            const admin = test.createUser(ContentGenerator.users.user());

            await ViewResolver.getInstance().getViewById(view._hid.toString(), admin);

            // The user table sits on system/users, its config names the bundle by hid.
            expect(aggregate).toHaveBeenCalledWith("system", "users");
        });


        it("should not get a not existing View", async () => {
            const user = test.createUser(ContentGenerator.users.user());
            const fetchedView = await ViewResolver.getInstance().getViewById("View.5e464570b8bb5fe826741c97", user);
            expect(fetchedView).toBeUndefined;
        });


        describe("display widget of a table column", () => {
            // Sets the widget of the first column on the loaded view and removes it after the test.
            const withColumnWidget = async (widgetHid: string, run: () => Promise<void>) => {
                const columns = ViewService.getInstance().getViewById(view._hid.toString()).values.viewType.table.columns;
                columns[0].widget = widgetHid as (typeof columns)[0]["widget"];
                try {
                    await run();
                } finally {
                    delete columns[0].widget;
                }
            };

            // The populate of the view already resolves a widget that exists. This test checks the answer as a whole.
            it("returns the widget of a column populated", async () => {
                const admin = test.createUser(ContentGenerator.users.user());
                const widgetHid = String(SystemConfigurationService.getInstance().getConfigurationsByType("fieldWidget")[0].configuration._hid);

                await withColumnWidget(widgetHid, async () => {
                    const fetchedView = await ViewResolver.getInstance().getViewById(view._hid.toString(), admin);
                    const widget = fetchedView.viewType.table.columns[0].widget as unknown as { _hid: string };
                    expect(typeof widget).toBe("object");
                    expect(String(widget._hid)).toBe(widgetHid);
                });
            });

            // This test protects the extra populate step of the table (populateViewType in _populate).
            it("drops a widget that does not exist", async () => {
                const admin = test.createUser(ContentGenerator.users.user());

                await withColumnWidget("FieldWidget.5e464570b8bb5fe826741c97", async () => {
                    const fetchedView = await ViewResolver.getInstance().getViewById(view._hid.toString(), admin);
                    expect(fetchedView.viewType.table.columns[0].widget).toBeUndefined();
                    // The other values of the column stay.
                    expect(fetchedView.viewType.table.columns[0].field).toBeDefined();
                });
            });
        });
    });

    describe("createView", () => {

        it("should create a View", async () => {
            const user = test.createUser(ContentGenerator.users.user());

            const newView: IView = {
                ...ConfigurationGenerator.views.userTable(),
                _hid: "View.60225da27a5b7d4bff0bf776",
                name: "my",
                label: "My View",
                type: "view",
                bundle: bundle._hid.toString(),
                entities: [entity._hid],
            };
    
            const createdView = await ViewResolver.getInstance().createView(newView, user);
    
            expect(createdView).toBeDefined();
            expect(createdView.entity).toHaveProperty("fields");
            expect(createdView.name).toEqual("my");
        });


        it("should create a partial View with permissions", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("View", ["create"], {type: "disallow", fields: ["description"]}),
                ContentGenerator.users.permission("View", ["all"]),
                ContentGenerator.users.permission("Bundle", ["all"]),
                ContentGenerator.users.permission("Entity", ["all"]),
            ]));

            const newView: IView = {
                ...ConfigurationGenerator.views.userTable(),
                name: "my2",
                label: "My View",
                type: "view",
                description: "my description witch should be cleared",
                bundle: bundle._hid.toString(),
                entities: [entity._hid],
            };
    
            const createdView = await ViewResolver.getInstance().createView(newView, user);
    
            expect(createdView.name).toBe("my2");
            expect(createdView.label).toBe("My View");
            expect(createdView.description).toBeUndefined();
        });
      
      
        it("should not create a view with a required field without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("View", ["all"]),
                ContentGenerator.users.permission("View", ["all"], {type: "disallow", fields: ["name"]}),
            ]));

            const newView: IView = {
                ...ConfigurationGenerator.views.userTable(),
                name: "my",
                label: "My View",
                type: "view",
                bundle: bundle._hid.toString(),
                entities: [entity._hid],
            };
    
            expect.assertions(1);

            try {
                await ViewResolver.getInstance().createView(newView, user);
            } catch (e) {
                expect(e instanceof ValidationError).toBeTruthy();
            }
        });
        
    });



    describe("updateView", () => {

        it("should update a View", async () => {
            const user = test.createUser(ContentGenerator.users.user());

            let newView: IView = {
                ...ConfigurationGenerator.views.userTable(),
                name: "test",
                label: "My View",
                type: "view",
                bundle: bundle._hid.toString(),
                entities: [entity._hid],
            };
            delete newView._hid;

            const updatedView = await ViewResolver.getInstance().updateView(view._hid.toString(), newView, user);
            
            expect(updatedView).toBeDefined;
            expect(updatedView.viewType.table).toBeDefined;
            expect(updatedView.viewType.table.columns).toHaveLength(3);
            expect(updatedView.name).toBe("user_table");
            expect(updatedView.label).toBe("My View");
        });


        it("should update a partial View with permissions", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("View", ["update"], {type: "disallow", fields: ["label"]}),
                ContentGenerator.users.permission("View", ["all"]),
            ]));

            const newView: Partial<IView> = {
                label: "My new View",
                description: "my description",
            };
    
            const updatedView = await ViewResolver.getInstance().updateView(view._hid.toString(), newView, user);
            expect(updatedView.name).toBe("user_table");
            expect(updatedView.label).toBe("My View");
            expect(updatedView.description).toBe("my description");
        });
      
      
        it("should update a view with a required field without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("View", ["all"], {type: "disallow", fields: ["name"]}),
                ContentGenerator.users.permission("View", ["all"]),
            ]));

            const newView: IView = {
                ...ConfigurationGenerator.views.userTable(),
                name: "my",
                label: "My new View",
                type: "view",
                bundle: bundle._hid.toString(),
                entities: [entity._hid],
            };
    
            const updatedView = await ViewResolver.getInstance().updateView(view._hid.toString(), newView, user);
            expect(updatedView.name).toBeUndefined();
            expect(updatedView.label).toBe("My new View");
        });
        
    });
    

});