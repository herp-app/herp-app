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
 * @file A planner view keeps the typed hids of its fields when it is saved (Field__dateOnly.<hex>,
 * never Field.<hex>). A view read gives the planner its fields as objects: the day field, the rank
 * field, the sum field of a capacity, and the limit entity of a capacity with its own fields and
 * its day and value field. The planner reads the field keys and types from them. A field hid of
 * another type is refused on save and never rewritten to the referenced type.
 */

const BUNDLE = "Bundle.6b0530438d6093b756cfdda9";
const ORDER_ENTITY = "Entity.6b053043ccce1d2e986a8d6d";
const CAPACITY_ENTITY = "Entity.6b053043a716739efc3d4ba2";
const F_PLANNED = "Field__dateOnly.6b053043d28cfbd2432864c2";
const F_RANK = "Field__number.6b053043b3bd0fab37e34c08";
const F_PINNED = "Field__boolean.6b0530447af857c6094ff57e";
const F_POINTS = "Field__number.6b0530445e612fe56dcc7d8a";
const F_CAPACITY_DAY = "Field__date.6b053044bfd3c3d49898ac50";
const F_CAPACITY_POINTS = "Field__number.6b0530449aa2755d19b7fb21";
const F_POT = "Field__string.6b053045819e35f79caeffc1";
const DISPLAY = "Display.6b0530451f7db8325fdd3f51";
const SYSTEM_FIELDS = {
    createdBy: "Field__reference.6075957b7867c07d94d7c841",
    createdAt: "Field__date.6075958f7f15687dd627c75e",
    updatedBy: "Field__reference.607599f7fab2fd835017bd59",
    updatedAt: "Field__date.60759a42b274fe83b67b6671",
    deleted: "Field__boolean.60758af6c22ee9738dd0898f",
};

describe("ViewResolver: a planner view", () => {
    const test = new TestSetup();

    const field = (hid: string, name: string, fieldType: string): void =>
        test.addConfiguration({ _hid: hid, type: "field", bundle: BUNDLE, name, label: name, fieldType, optional: true });

    test.addConfiguration({ _hid: BUNDLE, type: "bundle", name: "plant", label: "Plant" });
    field(F_PLANNED, "plannedDate", "dateOnly");
    field(F_RANK, "planRank", "number");
    field(F_PINNED, "planPinned", "boolean");
    field(F_POINTS, "plannedPoints", "number");
    field(F_CAPACITY_DAY, "capacityDate", "date");
    field(F_CAPACITY_POINTS, "capacityPoints", "number");
    field(F_POT, "pot", "string");
    test.addConfiguration({
        _hid: ORDER_ENTITY, type: "entity", bundle: BUNDLE, name: "order", label: "Order", disableTenantScope: true,
        fields: { ...SYSTEM_FIELDS, plannedDate: F_PLANNED, planRank: F_RANK, planPinned: F_PINNED, plannedPoints: F_POINTS },
    });
    test.addConfiguration({
        _hid: CAPACITY_ENTITY, type: "entity", bundle: BUNDLE, name: "capacityDay", label: "Capacity day", disableTenantScope: true,
        fields: { ...SYSTEM_FIELDS, capacityDate: F_CAPACITY_DAY, capacityPoints: F_CAPACITY_POINTS, pot: F_POT },
    });

    let viewHid = "";

    beforeAll(async () => {
        await test.beforeAll();
        test.configurations.push({ _hid: DISPLAY, type: "display", bundle: BUNDLE, name: "orderCard", label: "Order card", entity: ORDER_ENTITY });
        await LayoutService.getInstance().init();
        await DisplayService.getInstance().init();
        await MenuService.getInstance().init();
        await FormService.getInstance().init();
        await ViewService.getInstance().init();

        const created = await ViewResolver.getInstance().createView({
            type: "view",
            bundle: BUNDLE,
            name: "orderPlanner",
            label: "Order planner",
            entity: ORDER_ENTITY,
            viewType: {
                planner: {
                    dateField: F_PLANNED,
                    rankField: F_RANK,
                    pinField: F_PINNED,
                    cardDisplay: DISPLAY,
                    capacities: [
                        {
                            key: "people",
                            label: "People",
                            sumField: F_POINTS,
                            limit: { fromEntity: { entity: CAPACITY_ENTITY, dateField: F_CAPACITY_DAY, valueField: F_CAPACITY_POINTS, filter: "{\"pot\":{\"$eq\":\"people\"}}" } },
                        },
                        { key: "machine", label: "Machine", sumField: F_POINTS, limit: { value: 420 } },
                    ],
                    range: { weeks: 6, firstDayOfWeek: 1 },
                },
            },
        } as IView, test.createUser(ContentGenerator.users.user()));
        viewHid = String(created._hid);
    });

    afterEach(async () => {
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    const read = async (): Promise<IValues> => {
        const view = await ViewResolver.getInstance().getViewById(viewHid, test.createUser(ContentGenerator.users.user()));
        expect(view).toBeDefined();
        return (view?.viewType as IValues).planner as IValues;
    };
    const capacitiesOf = (planner: IValues): Array<IValues> => planner.capacities as Array<IValues>;
    const fromEntityOf = (capacity: IValues): IValues => (capacity.limit as IValues).fromEntity as IValues;

    it("stores the typed hids of its fields unchanged", () => {
        const stored = ViewService.getInstance().getViewById(viewHid).values.viewType.planner;

        expect(stored?.dateField).toBe(F_PLANNED);
        expect(stored?.rankField).toBe(F_RANK);
        expect(stored?.pinField).toBe(F_PINNED);
        expect(stored?.capacities?.[0].sumField).toBe(F_POINTS);
        expect(stored?.capacities?.[0].limit?.fromEntity?.dateField).toBe(F_CAPACITY_DAY);
        expect(stored?.capacities?.[0].limit?.fromEntity?.entity).toBe(CAPACITY_ENTITY);
        expect(stored?.capacities?.[1].limit).toEqual({ value: 420 });
    });

    it("gives the day, rank and pin field as objects", async () => {
        const planner = await read();

        expect(planner.dateField).toEqual(expect.objectContaining({ _hid: F_PLANNED, name: "plannedDate", fieldType: "dateOnly" }));
        expect(planner.rankField).toEqual(expect.objectContaining({ _hid: F_RANK, name: "planRank", fieldType: "number" }));
        expect(planner.pinField).toEqual(expect.objectContaining({ _hid: F_PINNED, name: "planPinned", fieldType: "boolean" }));
    });

    it("gives the sum field of a capacity as an object", async () => {
        const [people] = capacitiesOf(await read());

        expect(people.sumField).toEqual(expect.objectContaining({ _hid: F_POINTS, name: "plannedPoints", fieldType: "number" }));
    });

    it("gives the limit entity of a capacity with its fields as objects", async () => {
        const fromEntity = fromEntityOf(capacitiesOf(await read())[0]);
        const entity = fromEntity.entity as IValues;
        const fields = entity.fields as Record<string, IValues>;

        expect(entity).toEqual(expect.objectContaining({ _hid: CAPACITY_ENTITY, name: "capacityDay" }));
        expect(fields.capacityDate).toEqual(expect.objectContaining({ _hid: F_CAPACITY_DAY, name: "capacityDate", fieldType: "date" }));
        expect(fields.capacityPoints).toEqual(expect.objectContaining({ _hid: F_CAPACITY_POINTS, name: "capacityPoints", fieldType: "number" }));
        expect(fields.pot).toEqual(expect.objectContaining({ _hid: F_POT, name: "pot", fieldType: "string" }));
    });

    it("gives the day and value field of a limit entity as objects, and keeps its filter", async () => {
        const fromEntity = fromEntityOf(capacitiesOf(await read())[0]);

        expect(fromEntity.dateField).toEqual(expect.objectContaining({ _hid: F_CAPACITY_DAY, name: "capacityDate", fieldType: "date" }));
        expect(fromEntity.valueField).toEqual(expect.objectContaining({ _hid: F_CAPACITY_POINTS, name: "capacityPoints", fieldType: "number" }));
        expect(fromEntity.filter).toBe("{\"pot\":{\"$eq\":\"people\"}}");
    });

    it("refuses a rank field of another type on save and keeps the stored one", async () => {
        const stored = ViewService.getInstance().getViewById(viewHid).values.viewType.planner;
        const next = { ...stored, rankField: F_POT };

        await expect(ViewResolver.getInstance().updateView(viewHid, { viewType: { planner: next } } as unknown as IView, test.createUser(ContentGenerator.users.user())))
            .rejects.toThrow();
        expect(ViewService.getInstance().getViewById(viewHid).values.viewType.planner?.rankField).toBe(F_RANK);
    });

    it.each<[string, Record<string, unknown>]>([
        ["pin field", { pinField: F_POINTS }],
        ["sum field", { capacities: [{ key: "people", label: "People", sumField: F_POT }] }],
        ["limit value field", { capacities: [{ key: "people", label: "People", sumField: F_POINTS, limit: { fromEntity: { entity: CAPACITY_ENTITY, dateField: F_CAPACITY_DAY, valueField: F_CAPACITY_DAY } } }] }],
    ])("refuses a new planner view with a %s of another type", async (name, patch) => {
        const create = ViewResolver.getInstance().createView({
            type: "view",
            bundle: BUNDLE,
            name: `orderPlannerWrong${name.replace(/ /g, "")}`,
            label: "Order planner",
            entity: ORDER_ENTITY,
            viewType: { planner: { dateField: F_PLANNED, rankField: F_RANK, cardDisplay: DISPLAY, ...patch } },
        } as IView, test.createUser(ContentGenerator.users.user()));

        await expect(create).rejects.toThrow();
    });

    it("keeps a fixed limit and the days of the window", async () => {
        const planner = await read();

        expect(capacitiesOf(planner)[1].limit).toEqual({ value: 420 });
        expect(planner.range).toEqual({ weeks: 6, firstDayOfWeek: 1 });
    });
});
