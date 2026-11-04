import { jest } from '@jest/globals';
import Form, { type IForm } from "./Form.js";
import FormService from "./FormService.js";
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
import { legacyFormParams } from "../../../test/configTypes/legacyDescriptors.js";

/**
 * @file Unit tests of FormService: loading, creating and updating forms, and the `ensureForm` params
 * of a create and an update, built through the registered Form descriptor
 * (ConfigTypeRegistry.toParams) — the object its former hand-written builder built
 * (legacyFormParams), its actions mapped item by item, its action layout as it is, key order
 * included.
 */

// @ts-ignore
FormService.getInstance = jest.fn().mockImplementation(() => { return new FormService(); });

// @ts-ignore
BundleService.getInstance = jest.fn().mockImplementation(() => ({
    getBundleById: jest.fn().mockReturnValue({ name: "myBundle" }),
    init: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
}));

/** MigrationService's one stand-in: the operations of every save are read back from its calls. */
const createAndApplyMigration = jest.fn<MigrationService["createAndApplyMigration"]>().mockResolvedValue(null);

// @ts-ignore
MigrationService.getInstance = jest.fn().mockImplementation(() => ({ createAndApplyMigration }));

describe("Form App Tests", () => {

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
        expect(typeof formService.getForms().data[0].entity).toBe("string");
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

    it("a create and an update hand the migration the params the former builder built, key order included", async () => {
        const formService = FormService.getInstance();
        await formService.init();
        // The params of the one operation the last save handed MigrationService.
        const lastParams = () => {
            const calls = createAndApplyMigration.mock.calls;
            return calls[calls.length - 1][3][0].params;
        };
        // IForm types an action as the menu it populates to; the document holds its hid.
        const actionsOf = (...hids: Array<string>) => hids as unknown as IForm["actions"];
        const form: IForm = {
            ...ConfigurationGenerator.forms.user(),
            _hid: "Form.6ae87b3a50fb657aba38f73e",
            name: "parcelForm",
            label: "Parcel",
            description: "Edit a parcel",
            headerTitle: "{{values.name}}",
            actions: actionsOf("Menu.6ae8779960223e1219bde16c", "Menu.6ae8779e9339aea2f2740ce0"),
            actionLayout: ["save", "Menu.6ae8779960223e1219bde16c", "saveBack"],
        };

        const created = await formService.createForm(form);
        const createParams = lastParams();
        expect(Object.entries(createParams)).toEqual(Object.entries(legacyFormParams(created.values, "myBundle")));
        expect(createParams).toStrictEqual(legacyFormParams(created.values, "myBundle"));
        expect(createParams).toMatchObject({
            _hid: "Form.6ae87b3a50fb657aba38f73e", bundle: "myBundle", bundleHid: "Bundle.60225c7f7b6d3248e45a5f00",
            entity: form.entity.toString(),
            actions: ["Menu.6ae8779960223e1219bde16c", "Menu.6ae8779e9339aea2f2740ce0"],
            actionLayout: ["save", "Menu.6ae8779960223e1219bde16c", "saveBack"],
        });

        const updated = await formService.updateForm("Form.6ae87b3a50fb657aba38f73e", {
            ...form,
            label: "Parcels",
            description: undefined,
            actions: actionsOf("Menu.6ae8779e9339aea2f2740ce0"),
            actionLayout: ["saveBack"],
        });
        const updateParams = lastParams();
        expect(Object.entries(updateParams)).toEqual(Object.entries(legacyFormParams(updated.values, "myBundle")));
        expect(updateParams).toStrictEqual(legacyFormParams(updated.values, "myBundle"));
        expect(updateParams).toMatchObject({ _hid: "Form.6ae87b3a50fb657aba38f73e", label: "Parcels", actionLayout: ["saveBack"] });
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
