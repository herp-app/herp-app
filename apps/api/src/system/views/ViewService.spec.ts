import { jest } from '@jest/globals';
import View, { type IView } from "./View.js";
import ViewService from "./ViewService.js";
import _ from 'lodash';
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import LayoutService from "../layout/LayoutService.js";
import layoutSystemConfiguration from "../layout/LayoutSystemConfigurations.js";
import contentSystemConfiguration from "../content/ContentSystemConfigurations.js";
import userSystemConfiguration from "../user/UserSystemConfigurations.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import FieldService from "../fields/FieldService.js";
import BundleService from "../bundles/BundleService.js";
import MigrationService from "../migrations/MigrationService.js";
import ViewSchema from "./ViewSchema.js";
import type FieldBlock from "../fields/fields/FieldBlock.js";
import { VIEW_TYPE_KEYS } from "herp-types";
import type FieldDocument from "../fields/fields/FieldDocument.js";
import { VIEW_TYPES } from "./viewTypes.js";

/**
 * @file Specs of ViewService: loading, creating and updating views. The view schema has a block
 * for every view type.
 */

// @ts-ignore
ViewService.getInstance = jest.fn().mockImplementation(() => { return new ViewService(); });

// @ts-ignore
BundleService.getInstance = jest.fn().mockImplementation(() => ({
    getBundleById: jest.fn().mockReturnValue({ name: "myBundle" }),
    init: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
}));

// @ts-ignore
MigrationService.getInstance = jest.fn().mockImplementation(() => ({
    createAndApplyMigration: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
}));

describe("View App Tests", () => {

    let views: Array<IView>;

    const test = new TestSetup();

    beforeAll(async () => {
        test.disableSystemConfigurations();
        contentSystemConfiguration();
        layoutSystemConfiguration();
        userSystemConfiguration();
        await test.beforeAll();

        views = [ConfigurationGenerator.views.userTable()];
        test.configurations.push(views[0]);

        await FieldService.getInstance().init();
        jest.spyOn(SystemConfigurationService.getInstance(), "getConfigurationsByType").mockReturnValue([]);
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
        expect(ViewService.getInstance()).toBeInstanceOf(ViewService);
    });

    it("should load all views", async () => {
        const viewService = ViewService.getInstance();
        await viewService.init();

        expect(viewService.getViews()).toHaveLength(1);
        expect(viewService.getViews().data[0]).toBeInstanceOf(View);
        expect(viewService.getViews().data[0].name).toEqual(views[0].name);
    });

    it("should load all views and save views without _hid", async () => {

        let myViews = _.cloneDeep(views);
        delete myViews[0]._hid;

        test.mocks.ConfigurationService.getConfigurationsByType.mockImplementationOnce(() => myViews);
        const viewService = ViewService.getInstance();
        await viewService.init();

        expect(viewService.getViews()).toHaveLength(1);
        expect(viewService.getViews().data[0]).toBeInstanceOf(View);
        expect(viewService.getViews().data[0].label).toEqual(views[0].label);
        expect(test.mocks.ConfigurationDAO.set).toHaveBeenCalledTimes(1);
    });


    it("should update a view duplicate", async () => {
        test.mocks.ConfigurationService.getConfigurationsByType.mockImplementationOnce(async () => ([
            views[0],
            {
                ...views[0],
                label: "View Foobar",
            }
        ]));
        const viewService = ViewService.getInstance();
        await viewService.init();

        expect(viewService.getViews()).toHaveLength(1);
        expect(viewService.getViews().data[0].label).toEqual("View Foobar");
        expect(typeof viewService.getViews().data[0].entity).toBe("string");
    });



    it("should return all views", async () => {
        const viewService = ViewService.getInstance();
        await viewService.init();

        expect(viewService.getViews()).toHaveLength(1);
    });


    it("should return a specific view", async () => {
        const viewService = ViewService.getInstance();
        await viewService.init();
        const view = viewService.getViewById(views[0]._hid.toString());
        expect(view.name).toBe(views[0].name);
    });

    it("has a block in the view schema for every view type", () => {
        const viewTypeField = new ViewSchema().fields.viewType as FieldBlock;
        // The block carries its own _hid next to the view types.
        const keys = Object.keys(viewTypeField.getSubSchema().fields).filter((key) => key !== "_hid");
        expect(keys).toEqual([...VIEW_TYPE_KEYS]);
    });

    it.each([...VIEW_TYPE_KEYS])("the block %s of the view schema holds the schema of its own view type", (key) => {
        const viewTypeField = new ViewSchema().fields.viewType as FieldBlock;
        const branch = viewTypeField.getSubSchema().fields[key] as FieldDocument;
        expect(branch.name).toBe(key);
        const fieldKeys = Object.keys(branch.getSubSchema().fields).filter((fieldKey) => fieldKey !== "_hid");
        expect(fieldKeys).toEqual(Object.keys(VIEW_TYPES[key].schema.fields));
    });


    it("should return undefined of a not existing specific view", async () => {
        const viewService = ViewService.getInstance();
        await viewService.init();
        const view = viewService.getViewById("View.5e464570b8bb5fe826741c97");
        expect(view).toBeUndefined();
    });


    it("should create a view", async () => {
        const viewService = ViewService.getInstance();
        await viewService.init();

        const newView = await viewService.createView({
            ...ConfigurationGenerator.views.userTable(),
            name: "fooView",
        });

        expect(newView.name).toBe("fooView");
        expect(newView).toHaveProperty("_hid");
        expect(viewService.getViews()).toHaveLength(2);
    });


    it("should not create an existing view", async () => {
        const viewService = ViewService.getInstance();
        await viewService.init();

        expect.assertions(1);

        try {
            await viewService.createView(views[0]);
        } catch (e) {
            expect(e instanceof Error).toBeTruthy();
        }
    });



    it("should update a view", async () => {
        const viewService = ViewService.getInstance();
        await viewService.init();

        const newView = await viewService.updateView(
            views[0]._hid.toString(),
            {
                ...views[0],
                label: "Super View",
                name: "viewBar",
            }
        );

        expect(newView.label).toBe("Super View");
        expect(newView).toHaveProperty("_hid");
        expect(viewService.getViews()).toHaveLength(1);
        expect(viewService.getViews().data[0].label).toEqual("Super View");
    });

    it("should not update a not existing view", async () => {
        const viewService = ViewService.getInstance();
        await viewService.init();

        expect.assertions(1);

        try {
            await viewService.updateView(
                "View.5e46457051e6aab371ec6688",
                views[0],
            );
        } catch (e) {
            expect(e instanceof Error).toBeTruthy();
        }
    });


});
