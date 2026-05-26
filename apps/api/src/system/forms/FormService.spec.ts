import { jest } from '@jest/globals';
import Form, { type IForm } from "./Form.js";
import FormService from "./FormService.js";
import _ from 'lodash';
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import ReferenceValue from "../fields/fields/ReferenceValue.js";
import LayoutService from "../layout/LayoutService.js";
import layoutSystemConfiguration from "../layout/LayoutSystemConfigurations.js";
import contentSystemConfiguration from "../content/ContentSystemConfigurations.js";
import userSystemConfiguration from "../user/UserSystemConfigurations.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import FieldService from "../fields/FieldService.js";
import BundleService from "../bundles/BundleService.js";
import MigrationService from "../migrations/MigrationService.js";

// @ts-ignore
FormService.getInstance = jest.fn().mockImplementation(() => { return new FormService(); });

// @ts-ignore
BundleService.getInstance = jest.fn().mockImplementation(() => ({
    getBundleById: jest.fn().mockReturnValue({ name: "myBundle" }),
    init: jest.fn().mockResolvedValue(undefined),
}));

// @ts-ignore
MigrationService.getInstance = jest.fn().mockImplementation(() => ({
    createAndApplyMigration: jest.fn().mockResolvedValue(undefined),
}));

describe("Form Service Tests", () => {

    let forms: Array<IForm>;

    const test = new TestSetup();

    beforeAll(async () => {
        test.disableSystemConfigurations();
        contentSystemConfiguration();
        layoutSystemConfiguration();
        userSystemConfiguration();
        await test.beforeAll();

        forms = [ConfigurationGenerator.forms.user()];
        test.configurations.push(forms[0]);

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
        expect(FormService.getInstance()).toBeInstanceOf(FormService);
    });

    it("should load all forms", async () => {
        const formService = FormService.getInstance();
        await formService.init();

        expect(formService.getForms().data).toHaveLength(1);
        expect(formService.getForms().data[0]).toBeInstanceOf(Form);
        expect(formService.getForms().data[0].name).toEqual(forms[0].name);
    });

    it("should load all forms and save forms without _hid", async () => {

        let myForms = _.cloneDeep(forms);
        delete myForms[0]._hid;

        test.mocks.ConfigurationService.getConfigurationsByType.mockImplementationOnce(() => myForms);
        const formService = FormService.getInstance();
        await formService.init();

        expect(formService.getForms().data).toHaveLength(1);
        expect(formService.getForms().data[0]).toBeInstanceOf(Form);
        expect(formService.getForms().data[0].label).toEqual(forms[0].label);
        expect(test.mocks.ConfigurationDAO.set).toHaveBeenCalledTimes(1);
    });


    it("should update a form duplicate", async () => {
        test.mocks.ConfigurationService.getConfigurationsByType.mockImplementationOnce(async () => ([
            forms[0],
            {
                ...forms[0],
                label: "Form Foobar",
                tooltip: "Have a drink at foo bar",
            }
        ]));
        const formService = FormService.getInstance();
        await formService.init();

        expect(formService.getForms().data).toHaveLength(1);
        expect(formService.getForms().data[0].label).toEqual("Form Foobar");
        expect(formService.getForms().data[0].entity).toBeInstanceOf(ReferenceValue);
    });



    it("should return all forms", async () => {
        const formService = FormService.getInstance();
        await formService.init();

        expect(formService.getForms()).toHaveLength(1);
    });


    it("should return a specific form", async () => {
        const formService = FormService.getInstance();
        await formService.init();
        const form = formService.getFormById(forms[0]._hid.toString());
        expect(form.name).toBe(forms[0].name);
    });

    it("should return undefined of a not existing specific form", async () => {
        const formService = FormService.getInstance();
        await formService.init();
        const form = formService.getFormById("Form.5e464570b8bb5fe826741c97");
        expect(form).toBeUndefined();
    });


    it("should create a form", async () => {
        const formService = FormService.getInstance();
        await formService.init();

        const newForm = await formService.createForm({
            ...ConfigurationGenerator.forms.user(),
            name: "fooForm",
        });

        expect(newForm.name).toBe("fooForm");
        expect(newForm).toHaveProperty("_hid");
        expect(formService.getForms()).toHaveLength(2);
    });


    it("should not create an existing form", async () => {
        const formService = FormService.getInstance();
        await formService.init();

        expect.assertions(1);

        try {
            await formService.createForm(forms[0]);
        } catch (e) {
            expect(e instanceof Error).toBeTruthy();
        }
    });



    it("should update a form", async () => {
        const formService = FormService.getInstance();
        await formService.init();

        const newForm = await formService.updateForm(
            forms[0]._hid.toString(),
            {
                ...forms[0],
                label: "Super Form",
                name: "formBar",
            }
        );

        expect(newForm.label).toBe("Super Form");
        expect(newForm).toHaveProperty("_hid");
        expect(formService.getForms().data).toHaveLength(1);
        expect(formService.getForms().data[0].label).toEqual("Super Form");
    });

    it("should not update a not existing form", async () => {
        const formService = FormService.getInstance();
        await formService.init();

        expect.assertions(1);

        try {
            await formService.updateForm(
                "Form.5e46457051e6aab371ec6688",
                forms[0],
            );
        } catch (e) {
            expect(e instanceof Error).toBeTruthy();
        }
    });


});
