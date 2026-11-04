import { jest } from '@jest/globals';
import Display from "./Display.js";
import type { IDisplay } from "./Display.js";
import DisplayService from "./DisplayService.js";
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
import { legacyDisplayParams } from "../../../test/configTypes/legacyDescriptors.js";

/**
 * @file Unit tests of DisplayService: loading, creating and updating displays, and the
 * `ensureDisplay` params of a create and an update, built through the registered Display
 * descriptor (ConfigTypeRegistry.toParams) — the object its former hand-written builder built
 * (legacyDisplayParams), its actions mapped item by item, key order included.
 */

// @ts-ignore
DisplayService.getInstance = jest.fn().mockImplementation(() => { return new DisplayService(); });

// @ts-ignore
BundleService.getInstance = jest.fn().mockImplementation(() => ({
    getBundleById: jest.fn().mockReturnValue({ name: "myBundle" }),
    init: jest.fn<() => Promise<void>>().mockResolvedValue(undefined),
}));

/** MigrationService's one stand-in: the operations of every save are read back from its calls. */
const createAndApplyMigration = jest.fn<MigrationService["createAndApplyMigration"]>().mockResolvedValue(null);

// @ts-ignore
MigrationService.getInstance = jest.fn().mockImplementation(() => ({ createAndApplyMigration }));

describe("Display App Tests", () => {

    let displays: Array<IDisplay>;

    const test = new TestSetup();

    beforeAll(async () => {
        test.disableSystemConfigurations();
        contentSystemConfiguration();
        layoutSystemConfiguration();
        userSystemConfiguration();
        await test.beforeAll();

        displays = [ConfigurationGenerator.displays.user()];
        test.configurations.push(displays[0]);

        await FieldService.getInstance().init();
        // Prevent system configurations from leaking into app init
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
        expect(DisplayService.getInstance()).toBeInstanceOf(DisplayService);
    });

    it("should load all displays", async () => {
        const displayService = DisplayService.getInstance();
        await displayService.init();

        expect(displayService.getDisplays().data).toHaveLength(1);
        expect(displayService.getDisplays().data[0]).toBeInstanceOf(Display);
        expect(displayService.getDisplays().data[0].name).toEqual(displays[0].name);
    });

    it("should load all displays and save displays without _hid", async () => {

        let myDisplays = _.cloneDeep(displays);
        delete myDisplays[0]._hid;

        test.mocks.ConfigurationService.getConfigurationsByType.mockImplementationOnce(() => myDisplays);
        const displayService = DisplayService.getInstance();
        await displayService.init();

        expect(displayService.getDisplays().data).toHaveLength(1);
        expect(displayService.getDisplays().data[0]).toBeInstanceOf(Display);
        expect(displayService.getDisplays().data[0].label).toEqual(displays[0].label);
        expect(test.mocks.ConfigurationDAO.set).toHaveBeenCalledTimes(1);
    });


    it("should update a display duplicate", async () => {
        test.mocks.ConfigurationService.getConfigurationsByType.mockImplementationOnce(async () => ([
            displays[0],
            {
                ...displays[0],
                label: "Display Foobar",
                tooltip: "Have a drink at foo bar",
            }
        ]));
        const displayService = DisplayService.getInstance();
        await displayService.init();

        expect(displayService.getDisplays().data).toHaveLength(1);
        expect(displayService.getDisplays().data[0].label).toEqual("Display Foobar");
        expect(typeof displayService.getDisplays().data[0].entity).toBe("string");
    });



    it("should return all displays", async () => {
        const displayService = DisplayService.getInstance();
        await displayService.init();

        expect(displayService.getDisplays()).toHaveLength(1);
    });


    it("should return a specific display", async () => {
        const displayService = DisplayService.getInstance();
        await displayService.init();
        const display = displayService.getDisplayById(displays[0]._hid.toString());
        expect(display.name).toBe(displays[0].name);
    });

    it("should return undefined of a not existing specific display", async () => {
        const displayService = DisplayService.getInstance();
        await displayService.init();
        const display = displayService.getDisplayById("Display.5e464570b8bb5fe826741c97");
        expect(display).toBeUndefined();
    });


    it("should create a display", async () => {
        const displayService = DisplayService.getInstance();
        await displayService.init();

        const newDisplay = await displayService.createDisplay({
            ...ConfigurationGenerator.displays.user(),
            name: "fooDisplay",
        });

        expect(newDisplay.name).toBe("fooDisplay");
        expect(newDisplay).toHaveProperty("_hid");
        expect(displayService.getDisplays()).toHaveLength(2);
    });


    it("should not create an existing display", async () => {
        const displayService = DisplayService.getInstance();
        await displayService.init();

        expect.assertions(1);

        try {
            await displayService.createDisplay(displays[0]);
        } catch (e) {
            expect(e instanceof Error).toBeTruthy();
        }
    });



    it("should update a display", async () => {
        const displayService = DisplayService.getInstance();
        await displayService.init();

        const newDisplay = await displayService.updateDisplay(
            displays[0]._hid.toString(),
            {
                ...displays[0],
                label: "Super Display",
                name: "displayBar",
            }
        );

        expect(newDisplay.label).toBe("Super Display");
        expect(newDisplay).toHaveProperty("_hid");
        expect(displayService.getDisplays().data).toHaveLength(1);
        expect(displayService.getDisplays().data[0].label).toEqual("Super Display");
    });

    it("a create and an update hand the migration the params the former builder built, key order included", async () => {
        const displayService = DisplayService.getInstance();
        await displayService.init();
        // The params of the one operation the last save handed MigrationService.
        const lastParams = () => {
            const calls = createAndApplyMigration.mock.calls;
            return calls[calls.length - 1][3][0].params;
        };
        // IDisplay types an action as the menu it populates to; the document holds its hid.
        const actionsOf = (...hids: Array<string>) => hids as unknown as IDisplay["actions"];
        const display: IDisplay = {
            ...ConfigurationGenerator.displays.user(),
            _hid: "Display.6ae8779914993fad05f2a77a",
            name: "parcelDisplay",
            label: "Parcel",
            description: "A parcel at a glance",
            headerTitle: "{{values.name}}",
            defaultFieldDesign: "box",
            actions: actionsOf("Menu.6ae8779960223e1219bde16c", "Menu.6ae8779e9339aea2f2740ce0"),
        };

        const created = await displayService.createDisplay(display);
        const createParams = lastParams();
        expect(Object.entries(createParams)).toEqual(Object.entries(legacyDisplayParams(created.values, "myBundle")));
        expect(createParams).toStrictEqual(legacyDisplayParams(created.values, "myBundle"));
        expect(createParams).toMatchObject({
            _hid: "Display.6ae8779914993fad05f2a77a", bundle: "myBundle", bundleHid: "Bundle.60225c7f7b6d3248e45a5f00",
            entity: display.entity.toString(), defaultFieldDesign: "box",
            actions: ["Menu.6ae8779960223e1219bde16c", "Menu.6ae8779e9339aea2f2740ce0"],
        });

        const updated = await displayService.updateDisplay("Display.6ae8779914993fad05f2a77a", {
            ...display,
            label: "Parcels",
            description: undefined,
            actions: actionsOf("Menu.6ae8779e9339aea2f2740ce0"),
        });
        const updateParams = lastParams();
        expect(Object.entries(updateParams)).toEqual(Object.entries(legacyDisplayParams(updated.values, "myBundle")));
        expect(updateParams).toStrictEqual(legacyDisplayParams(updated.values, "myBundle"));
        expect(updateParams).toMatchObject({ _hid: "Display.6ae8779914993fad05f2a77a", label: "Parcels" });
    });

    it("should not update a not existing display", async () => {
        const displayService = DisplayService.getInstance();
        await displayService.init();

        expect.assertions(1);

        try {
            await displayService.updateDisplay(
                "Display.5e46457051e6aab371ec6688",
                displays[0],
            );
        } catch (e) {
            expect(e instanceof Error).toBeTruthy();
        }
    });


});
