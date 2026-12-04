import type { IValues } from "../system/fields/BaseCollection.js";
import type { IView } from "../system/views/View.js";
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import DisplayService from "../system/displays/DisplayService.js";
import FormService from "../system/forms/FormService.js";
import LayoutService from "../system/layout/LayoutService.js";
import MenuService from "../system/menu/MenuService.js";
import ViewService from "../system/views/ViewService.js";
import ViewResolver from "./ViewResolver.js";

/**
 * @file A view update merges onto the stored view. A key that is left out keeps its stored value,
 * also inside the range and inside a capacity, and capacities are paired by their index. The
 * planner editor of the view designer (plannerFormValues.ts) therefore sends null for an emptied
 * key and sends every key of every capacity. These tests pin that this clears the key on save and
 * that a removed capacity gives nothing to the capacity that moves to its place.
 */

const BUNDLE = "Bundle.6b05436cb5594ac79f91b335";
const ORDER_ENTITY = "Entity.6b05436caca55ec04889476c";
const CAPACITY_ENTITY = "Entity.6b05436cf9823c9fc8521004";
const F_PLANNED = "Field__dateOnly.6b05436c6bfc93ba66f3cb5e";
const F_RANK = "Field__number.6b05436c6f644240d54989e3";
const F_POINTS = "Field__number.6b05436c9785c1c9af7fd417";
const F_CAPACITY_DAY = "Field__date.6b05436d13adc101b4218230";
const F_CAPACITY_POINTS = "Field__number.6b05436d9706c225219ed30d";
const F_POT = "Field__string.6b05436d7c27e800bb82b9c8";
const DISPLAY = "Display.6b05436d0167be2979d1ad7f";
const SYSTEM_FIELDS = {
    createdBy: "Field__reference.6075957b7867c07d94d7c841",
    createdAt: "Field__date.6075958f7f15687dd627c75e",
    updatedBy: "Field__reference.607599f7fab2fd835017bd59",
    updatedAt: "Field__date.60759a42b274fe83b67b6671",
    deleted: "Field__boolean.60758af6c22ee9738dd0898f",
};
const POT_FILTER = "{\"pot\":{\"$eq\":\"people\"}}";

describe("ViewResolver: a planner update clears emptied keys", () => {
    const test = new TestSetup();

    const field = (hid: string, name: string, fieldType: string): void =>
        test.addConfiguration({ _hid: hid, type: "field", bundle: BUNDLE, name, label: name, fieldType, optional: true });

    test.addConfiguration({ _hid: BUNDLE, type: "bundle", name: "plantUpdate", label: "Plant" });
    field(F_PLANNED, "plannedDate", "dateOnly");
    field(F_RANK, "planRank", "number");
    field(F_POINTS, "plannedPoints", "number");
    field(F_CAPACITY_DAY, "capacityDate", "date");
    field(F_CAPACITY_POINTS, "capacityPoints", "number");
    field(F_POT, "pot", "string");
    test.addConfiguration({
        _hid: ORDER_ENTITY, type: "entity", bundle: BUNDLE, name: "orderUpdate", label: "Order", disableTenantScope: true,
        fields: { ...SYSTEM_FIELDS, plannedDate: F_PLANNED, planRank: F_RANK, plannedPoints: F_POINTS },
    });
    test.addConfiguration({
        _hid: CAPACITY_ENTITY, type: "entity", bundle: BUNDLE, name: "capacityDayUpdate", label: "Capacity day", disableTenantScope: true,
        fields: { ...SYSTEM_FIELDS, capacityDate: F_CAPACITY_DAY, capacityPoints: F_CAPACITY_POINTS, pot: F_POT },
    });

    const people = {
        key: "people",
        label: "People",
        sumField: F_POINTS,
        limit: { fromEntity: { entity: CAPACITY_ENTITY, dateField: F_CAPACITY_DAY, valueField: F_CAPACITY_POINTS, filter: POT_FILTER } },
    };
    const machine = { key: "machine", label: "Machine", sumField: F_POINTS, limit: { value: 420 } };

    let counter = 0;

    beforeAll(async () => {
        await test.beforeAll();
        test.configurations.push({ _hid: DISPLAY, type: "display", bundle: BUNDLE, name: "orderUpdateCard", label: "Order card", entity: ORDER_ENTITY });
        await LayoutService.getInstance().init();
        await DisplayService.getInstance().init();
        await MenuService.getInstance().init();
        await FormService.getInstance().init();
        await ViewService.getInstance().init();
    });

    afterEach(async () => {
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    /** A new planner view with two capacities and a range, so every test starts from the same state. */
    const createPlannerView = async (): Promise<string> => {
        counter += 1;
        const created = await ViewResolver.getInstance().createView({
            type: "view",
            bundle: BUNDLE,
            name: `orderUpdatePlanner${counter}`,
            label: "Order planner",
            entity: ORDER_ENTITY,
            viewType: {
                planner: {
                    dateField: F_PLANNED,
                    rankField: F_RANK,
                    cardDisplay: DISPLAY,
                    capacities: [people, machine],
                    range: { weeks: 6, hideWeekends: true, firstDayOfWeek: 7 },
                },
            },
        } as IView, test.createUser(ContentGenerator.users.user()));
        return String(created._hid);
    };

    const stored = (viewHid: string): IValues =>
        ViewService.getInstance().getViewById(viewHid).values.viewType.planner as IValues;

    const update = async (viewHid: string, patch: Record<string, unknown>): Promise<IValues> => {
        const next = { ...stored(viewHid), ...patch };
        await ViewResolver.getInstance().updateView(viewHid, { viewType: { planner: next } } as unknown as IView, test.createUser(ContentGenerator.users.user()));
        return stored(viewHid);
    };

    it("keeps the stored weeks when the range leaves them out", async () => {
        const viewHid = await createPlannerView();

        const after = await update(viewHid, { range: { hideWeekends: false } });

        expect(after.range).toEqual({ weeks: 6, hideWeekends: false, firstDayOfWeek: 7 });
    });

    it("clears the weeks and the first day of the week sent as null", async () => {
        const viewHid = await createPlannerView();

        const after = await update(viewHid, { range: { weeks: null, hideWeekends: false, firstDayOfWeek: null } });

        expect(after.range).toEqual({ hideWeekends: false });
    });

    it("gives the limit of a removed capacity to the next one when the keys are left out", async () => {
        const viewHid = await createPlannerView();

        const after = await update(viewHid, { capacities: [{ key: "machine", label: "Machine", sumField: F_POINTS }] });

        expect((after.capacities as IValues[])[0].limit).toEqual(people.limit);
    });

    it("gives nothing of a removed capacity to the next one when every key is sent", async () => {
        const viewHid = await createPlannerView();

        const after = await update(viewHid, { capacities: [{ ...machine, limit: null }] });

        expect(after.capacities).toEqual([{ key: "machine", label: "Machine", sumField: F_POINTS }]);
    });

    it("switches a limit from records to a fixed limit and back without keys of the other kind", async () => {
        const viewHid = await createPlannerView();

        const swapped = await update(viewHid, { capacities: [machine, people] });

        expect(swapped.capacities).toEqual([machine, people]);
    });

    it("clears the label, the sum field, the day field, the value field and the filter sent as null", async () => {
        const viewHid = await createPlannerView();

        const after = await update(viewHid, {
            capacities: [
                { key: "people", label: null, sumField: null, limit: { fromEntity: { entity: CAPACITY_ENTITY, dateField: null, valueField: null, filter: null } } },
                machine,
            ],
        });

        expect(after.capacities).toEqual([
            { key: "people", limit: { fromEntity: { entity: CAPACITY_ENTITY } } },
            machine,
        ]);
    });
});
