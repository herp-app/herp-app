import { jest } from '@jest/globals';
import * as Fs from 'fs';
import * as Path from 'path';
import * as os from 'os';
import * as yaml from 'js-yaml';
import type { IMigrationOperation, IMigrationOperationParams, ILayoutElement, ILayoutRegion } from "herp-types";
import type { ILayout, ILayoutConfiguration } from "./Layout.js";
import type { IDisplay } from "../displays/Display.js";
import type { IForm } from "../forms/Form.js";
import TestSetup from "../../../test/TestSetup.js";
import layoutSystemConfiguration from "./LayoutSystemConfigurations.js";
import contentSystemConfiguration from "../content/ContentSystemConfigurations.js";
import userSystemConfiguration from "../user/UserSystemConfigurations.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import FieldService from "../fields/FieldService.js";
import BundleService from "../bundles/BundleService.js";
import MigrationService from "../migrations/MigrationService.js";
import ConfigMigrationAdapter from "../migrations/ConfigMigrationAdapter.js";
import LayoutService from "./LayoutService.js";
import LayoutSchema from "./LayoutSchema.js";
import DisplayService from "../displays/DisplayService.js";
import DisplaySchema from "../displays/DisplaySchema.js";
import FormService from "../forms/FormService.js";
import FormSchema from "../forms/FormSchema.js";
import HerpId from "../utils/idProvider/IdProvider.js";

/**
 * @file Round-trip specs of the detail-page configuration keys through the real services and the
 * real yml writer: a layout with page areas and slot presentation keys, and displays/forms with
 * host presentation defaults and placements (read widget, label placement) are written by
 * their service, read back and rebuilt unchanged; cleared keys are deleted from the yml, a cleared
 * value and an absent key are the same state, and configs without the new keys are written
 * byte for byte as before. The field design is gone: a display keeps it neither as host default nor
 * on a placement. Every written placement carries its stable id (`Item.<24 hex>`). A workflow
 * actions element without any setting survives the round trip as an empty object.
 */

const BUNDLE_NAME = "myBundle";
const BUNDLE_HID = "Bundle.60225c7f7b6d3248e45a5f00";

function readYaml(filePath: string): Record<string, unknown> {
    return yaml.load(Fs.readFileSync(filePath, 'utf-8')) as Record<string, unknown>;
}

type WrittenLayouts = Array<{ slots?: Array<Record<string, unknown>> }>;

/** The stable ids of the placements of written layouts, in their order. */
function slotIdsOf(layouts: unknown): Array<string> {
    return (layouts as WrittenLayouts).flatMap((layout) => (layout.slots ?? []).map((slot) => String(slot._hid)));
}

/** Written layouts without the stable ids of their placements, to compare with a fixture that has none. */
function withoutSlotIds(layouts: unknown): unknown {
    return (layouts as WrittenLayouts).map((layout) => ({
        ...layout,
        ...(layout.slots ? { slots: layout.slots.map(({ _hid: _id, ...slot }) => slot) } : {}),
    }));
}

describe("Detail-page config round trip", () => {

    const test = new TestSetup();
    let tmpDir: string;
    let adapter: ConfigMigrationAdapter;
    /** Every operation the services handed to the migration service, in order. */
    let applied: IMigrationOperation[];

    /** The params of the last operation the services issued. */
    const lastParams = (): IMigrationOperationParams => {
        const last = applied[applied.length - 1];
        if (!last) { throw new Error("no migration operation was issued"); }
        return last.params;
    };

    beforeAll(async () => {
        test.disableSystemConfigurations();
        contentSystemConfiguration();
        layoutSystemConfiguration();
        userSystemConfiguration();
        await test.beforeAll();
        await FieldService.getInstance().init();
        jest.spyOn(SystemConfigurationService.getInstance(), "getConfigurationsByType").mockReturnValue([]);

        jest.spyOn(BundleService, "getInstance").mockReturnValue({
            getBundleById: () => ({ name: BUNDLE_NAME }),
        } as unknown as BundleService);

        // The services' migrations go straight to a real yml writer in a temp folder.
        jest.spyOn(MigrationService, "getInstance").mockReturnValue({
            createAndApplyMigration: async (_bundle: string, _source: string, _label: string, operations: IMigrationOperation[]) => {
                for (const operation of operations) {
                    applied.push(operation);
                    await adapter.run(operation.action, operation.params);
                }
                return null;
            },
        } as unknown as MigrationService);
    });

    beforeEach(async () => {
        await test.beforeEach();
        tmpDir = await Fs.promises.mkdtemp(Path.join(os.tmpdir(), 'herp-detail-page-'));
        await Fs.promises.mkdir(Path.join(tmpDir, BUNDLE_NAME), { recursive: true });
        await Fs.promises.writeFile(
            Path.join(tmpDir, BUNDLE_NAME, `${BUNDLE_NAME}.bundle.yml`),
            yaml.dump({ _hid: BUNDLE_HID, type: 'bundle', name: BUNDLE_NAME, label: BUNDLE_NAME }),
        );
        adapter = new ConfigMigrationAdapter(tmpDir);
        applied = [];
    });

    afterEach(async () => {
        await test.afterEach();
        await Fs.promises.rm(tmpDir, { recursive: true, force: true });
    });

    afterAll(async () => {
        await test.afterAll();
        jest.restoreAllMocks();
    });

    const usersEntity = () => SystemConfigurationService.getInstance().getHid("entity", "system", "users");
    const emailField = () => SystemConfigurationService.getInstance().getHid("field", "system", "userEmail");
    const configPath = (folder: string, name: string, type: string) => Path.join(tmpDir, BUNDLE_NAME, folder, `${name}.${type}.yml`);

    const region = (id: string, elements: ILayoutElement[]): ILayoutRegion => ({ id, layout: "stack", elements });

    describe("layout", () => {

        const detailLayout = (name: string): ILayout => ({
            _hid: new HerpId("Layout").toString(),
            type: "layout",
            bundle: BUNDLE_HID,
            name,
            label: "Detail page",
            root: {
                id: "root-region",
                layout: "stack",
                elements: [
                    { pageArea: { id: "area-media", props: { area: "headerMedia", region: region("media-region", [{ slot: { id: "slot-media" } }]) } } },
                    { pageArea: { id: "area-meta", props: { area: "headerMeta", region: region("meta-region", [{ slot: { id: "slot-meta", layout: "inline" } }]) } } },
                    { wrapper: { id: "wrapper-facts", props: { variant: "strip", labelPlacement: "inherit", region: region("facts-region", [{ slot: { id: "slot-facts", layout: "grid", labelPlacement: "left", minColumnWidth: 120 } }]) } } },
                    { fieldset: { id: "fieldset-contact", props: { label: "Contact", icon: "contact_mail", description: "How to reach the customer", region: region("contact-region", [{ slot: { id: "slot-contact" } }]) } } },
                ],
            },
            sidebarRail: { enabled: true, sections: [{ id: "timeline", label: "Activity", icon: "history" }, { id: "documents", label: "Documents" }] },
        });

        it("writes, reads back and rebuilds a detail-page layout unchanged", async () => {
            const fixture = detailLayout("detailPageLayout");
            const created = await LayoutService.getInstance().createLayout(fixture);

            const written = readYaml(configPath("layouts", "detailPageLayout", "layout"));
            const rebuilt = new LayoutSchema().build(written as unknown as ILayout).cloneValues();
            expect(rebuilt).toEqual(created.cloneValues());
            expect(rebuilt.root).toEqual(fixture.root);
            expect(rebuilt.sidebarRail).toEqual(fixture.sidebarRail);
            expect(await adapter.changeKind("ensureLayout", lastParams())).toBe("unchanged");
        });

        it("drops cleared slot and fieldset keys on update", async () => {
            const fixture = detailLayout("clearedLayout");
            await LayoutService.getInstance().createLayout(fixture);
            const next: ILayout = {
                ...fixture,
                root: region("root-region", [
                    { slot: { id: "slot-new" } },
                    { wrapper: { id: "wrapper-facts", props: { variant: "strip", labelPlacement: "inherit", region: region("facts-region", [{ slot: { id: "slot-facts", layout: "grid" } }]) } } },
                    { fieldset: { id: "fieldset-contact", props: { label: "Contact", region: region("contact-region", [{ slot: { id: "slot-contact" } }]) } } },
                ]),
            };
            await LayoutService.getInstance().updateLayout(String(fixture._hid), next);

            expect(readYaml(configPath("layouts", "clearedLayout", "layout")).root).toEqual(next.root);
        });
    });

    describe("display", () => {

        const layouts = (): ILayoutConfiguration[] => [{
            layout: new HerpId("Layout").toString(),
            slots: [
                {
                    slotId: "slot-facts",
                    element: { field: { fieldReference: emailField() } },
                    widget: new HerpId("FieldWidget").toString(),
                    displayWidget: new HerpId("FieldWidget").toString(),
                    labelPlacement: "left",
                },
            ],
        } as unknown as ILayoutConfiguration];

        const display = (name: string, extra: Partial<IDisplay> = {}): IDisplay => ({
            _hid: new HerpId("Display").toString(),
            type: "display",
            name,
            bundle: BUNDLE_HID,
            label: "Customer",
            entity: usersEntity(),
            ...extra,
        });

        it("writes, reads back and rebuilds the host defaults and placements unchanged", async () => {
            const fixture = display("detailDisplay", { defaultLabelPlacement: "left", hideEmptyFields: true, layouts: layouts() });
            const created = await DisplayService.getInstance().createDisplay(fixture);

            const written = readYaml(configPath("displays", "detailDisplay", "display"));
            expect(written).toMatchObject({ defaultLabelPlacement: "left", hideEmptyFields: true });
            expect(withoutSlotIds(written.layouts)).toEqual(fixture.layouts);
            expect(slotIdsOf(written.layouts).every((id) => /^Item\.[0-9a-f]{24}$/.test(id))).toBe(true);
            expect(new DisplaySchema().build(written as unknown as IDisplay).cloneValues()).toEqual(created.cloneValues());
            expect(await adapter.changeKind("ensureDisplay", lastParams())).toBe("unchanged");
        });

        it("keeps a workflow actions element without any setting", async () => {
            const withActions = [{
                layout: new HerpId("Layout").toString(),
                slots: [{ slotId: "actions", element: { workflowActions: {} } }],
            } as unknown as ILayoutConfiguration];
            const created = await DisplayService.getInstance().createDisplay(display("actionsDisplay", { layouts: withActions }));

            const written = readYaml(configPath("displays", "actionsDisplay", "display"));
            const slots = (written.layouts as WrittenLayouts)[0].slots ?? [];
            expect(slots).toHaveLength(1);
            expect(slots[0].element).toEqual({ workflowActions: {} });
            const rebuilt = new DisplaySchema().build(written as unknown as IDisplay).cloneValues();
            expect(rebuilt.layouts).toEqual(created.cloneValues().layouts);
            expect(await adapter.changeKind("ensureDisplay", lastParams())).toBe("unchanged");
        });

        it("deletes cleared keys and treats null like an absent key", async () => {
            const fixture = display("clearedDisplay", { defaultLabelPlacement: "left", hideEmptyFields: true });
            await DisplayService.getInstance().createDisplay(fixture);

            await DisplayService.getInstance().updateDisplay(String(fixture._hid), {
                ...fixture,
                defaultLabelPlacement: null,
                hideEmptyFields: null,
            } as unknown as IDisplay);

            const written = readYaml(configPath("displays", "clearedDisplay", "display"));
            expect(written).not.toHaveProperty("defaultLabelPlacement");
            expect(written).not.toHaveProperty("hideEmptyFields");
            expect(lastParams()).toMatchObject({ defaultLabelPlacement: null, hideEmptyFields: null });
            expect(await adapter.changeKind("ensureDisplay", lastParams())).toBe("unchanged");
        });

        it("keeps no field design, neither as host default nor on a placement", async () => {
            const fixture = {
                ...display("designDisplay"),
                defaultFieldDesign: "box",
                layouts: [{ layout: new HerpId("Layout").toString(), slots: [{ slotId: "slot-a", element: { field: { fieldReference: emailField() } }, fieldDesign: "none" }] }],
            } as unknown as IDisplay;
            await DisplayService.getInstance().createDisplay(fixture);

            const written = readYaml(configPath("displays", "designDisplay", "display"));
            expect(written).not.toHaveProperty("defaultFieldDesign");
            const slots = (written.layouts as Array<{ slots: Array<Record<string, unknown>> }>)[0].slots;
            expect(slots[0]).not.toHaveProperty("fieldDesign");
        });

        it("leaves an unset hideEmptyFields out of the params and reports it unchanged", async () => {
            await DisplayService.getInstance().createDisplay(display("plainDisplay"));

            expect(lastParams().hideEmptyFields).toBeUndefined();
            expect(readYaml(configPath("displays", "plainDisplay", "display"))).not.toHaveProperty("hideEmptyFields");
            expect(await adapter.changeKind("ensureDisplay", lastParams())).toBe("unchanged");
        });

        it("writes a display without the new keys byte for byte as before", async () => {
            const fixture = display("legacyDisplay", { layouts: [{ layout: new HerpId("Layout").toString(), slots: [{ slotId: "slot-a", element: { field: { fieldReference: emailField() } } }] } as unknown as ILayoutConfiguration] });
            await DisplayService.getInstance().createDisplay(fixture);
            const filePath = configPath("displays", "legacyDisplay", "display");
            const before = await Fs.promises.readFile(filePath, 'utf-8');
            expect(before).not.toMatch(/defaultLabelPlacement|hideEmptyFields|displayWidget|labelPlacement/);

            await DisplayService.getInstance().updateDisplay(String(fixture._hid), readYaml(filePath) as unknown as IDisplay);

            expect(await Fs.promises.readFile(filePath, 'utf-8')).toBe(before);
            expect(await adapter.changeKind("ensureDisplay", lastParams())).toBe("unchanged");
        });
    });

    describe("form", () => {

        const form = (name: string, extra: Partial<IForm> = {}): IForm => ({
            _hid: new HerpId("Form").toString(),
            type: "form",
            name,
            bundle: BUNDLE_HID,
            label: "Customer",
            entity: usersEntity(),
            ...extra,
        });

        it("writes, reads back and rebuilds the host defaults and placements unchanged", async () => {
            const fixture = form("detailForm", {
                defaultLabelPlacement: "left",
                layouts: [{
                    layout: new HerpId("Layout").toString(),
                    slots: [{ slotId: "slot-a", element: { field: { fieldReference: emailField() } }, labelPlacement: "left" }],
                } as unknown as ILayoutConfiguration],
            });
            const created = await FormService.getInstance().createForm(fixture);

            const written = readYaml(configPath("forms", "detailForm", "form"));
            expect(written).toMatchObject({ defaultLabelPlacement: "left" });
            expect(withoutSlotIds(written.layouts)).toEqual(fixture.layouts);
            expect(slotIdsOf(written.layouts)).toHaveLength(1);
            expect(slotIdsOf(written.layouts)[0]).toMatch(/^Item\.[0-9a-f]{24}$/);
            expect(new FormSchema().build(written as unknown as IForm).cloneValues()).toEqual(created.cloneValues());
            expect(await adapter.changeKind("ensureForm", lastParams())).toBe("unchanged");
        });

        it("deletes cleared keys and treats null like an absent key", async () => {
            const fixture = form("clearedForm", { defaultLabelPlacement: "left" });
            await FormService.getInstance().createForm(fixture);

            await FormService.getInstance().updateForm(String(fixture._hid), { ...fixture, defaultLabelPlacement: null } as unknown as IForm);

            const written = readYaml(configPath("forms", "clearedForm", "form"));
            expect(written).not.toHaveProperty("defaultLabelPlacement");
            expect(await adapter.changeKind("ensureForm", lastParams())).toBe("unchanged");
        });

        it("writes a form without the new keys byte for byte as before", async () => {
            const fixture = form("legacyForm", { headerTitle: "Customer" });
            await FormService.getInstance().createForm(fixture);
            const filePath = configPath("forms", "legacyForm", "form");
            const before = await Fs.promises.readFile(filePath, 'utf-8');
            expect(before).not.toMatch(/defaultFieldDesign|defaultLabelPlacement/);

            await FormService.getInstance().updateForm(String(fixture._hid), readYaml(filePath) as unknown as IForm);

            expect(await Fs.promises.readFile(filePath, 'utf-8')).toBe(before);
            expect(await adapter.changeKind("ensureForm", lastParams())).toBe("unchanged");
        });
    });
});
