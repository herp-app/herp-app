import type { IEntity, IValues } from "herp-types";
import { describe, expect, it } from "vitest";
import { plannerFromFormValues, plannerToFormValues } from "./plannerFormValues";

/**
 * @file Tests of the mapping between viewType.planner and the values of the planner editor form.
 * The form holds hids, the configuration can hold loaded objects. A round trip without a change
 * must give no change, so the designer never sees a change nobody made. A change writes only the
 * keys that changed and keeps the rest as it is. An emptied key below the top level is written as
 * null, because the api update keeps a key that is left out.
 */

const ENTITY_HID = "Entity.6b053bb75b0ea4786938e0cb";
const LIMIT_ENTITY_HID = "Entity.6b053bb8c5a337c75a5198ce";
const DUE_HID = "Field__dateOnly.6b053bb8a03910c78aef1fc6";
const RANK_HID = "Field__number.6b053bba0ff153280b0be4bc";
const PIN_HID = "Field__boolean.6b053bbabf231b230b80c0a7";
const GROUP_HID = "Field__enumeration.6b053bbb9ed8c840c681658f";
const POINTS_HID = "Field__number.6b053bbbda5bf7639b004190";
const DISPLAY_HID = "Display.6b053bbb0d071572f2e73dbf";
const FORM_HID = "Form.6b053bbb13f88e9282d5beb4";
const LIMIT_DAY_HID = "Field__date.6b053bbbbafa19a53451e1e9";
const LIMIT_VALUE_HID = "Field__number.6b053bbc29d636e66c97c432";
const MENU_HID = "Menu.6b053bbc8f086491108ec4a0";
const TITLE_HID = "Field__string.6b053bbc3ff10075c9496baf";

function fieldOf(hid: string, name: string, fieldType: string): Record<string, unknown> {
    return { _hid: hid, type: "field", name, label: name, fieldType };
}

const DUE = fieldOf(DUE_HID, "due", "dateOnly");
const RANK = fieldOf(RANK_HID, "rank", "number");
const PIN = fieldOf(PIN_HID, "pinned", "boolean");
const GROUP = fieldOf(GROUP_HID, "machine", "enumeration");
const POINTS = fieldOf(POINTS_HID, "points", "number");
const TITLE = fieldOf(TITLE_HID, "title", "string");

const ENTITY = {
    _hid: ENTITY_HID,
    type: "entity",
    bundle: "Bundle.6b053bbc813db82617deab71",
    name: "job",
    label: "Job",
    fields: { due: DUE, rank: RANK, pinned: PIN, machine: GROUP, points: POINTS, title: TITLE },
} as unknown as IEntity;

const LIMIT_ENTITY = { _hid: LIMIT_ENTITY_HID, type: "entity", name: "capacityDay", fields: {} };

/** A planner as the api sends it: every reference is a loaded object. */
function loadedPlanner(): Record<string, unknown> {
    return {
        dateField: DUE,
        rankField: RANK,
        pinField: PIN,
        groupField: GROUP,
        cardDisplay: { _hid: DISPLAY_HID, type: "display", name: "jobCard" },
        editForm: { _hid: FORM_HID, type: "form", name: "jobForm" },
        itemActions: [{ _hid: MENU_HID, type: "menu", name: "open" }],
        capacities: [
            { key: "people", label: "People", sumField: POINTS, limit: { value: 420 } },
            {
                key: "machine",
                label: "Machine",
                sumField: POINTS,
                limit: {
                    fromEntity: {
                        entity: LIMIT_ENTITY,
                        dateField: fieldOf(LIMIT_DAY_HID, "day", "date"),
                        valueField: fieldOf(LIMIT_VALUE_HID, "points", "number"),
                        filter: "{\"_hid\":\"\",\"fields\":{\"kind\":{\"$eq\":\"machine\"}}}",
                    },
                },
            },
        ],
        range: { weeks: 6, hideWeekends: true, firstDayOfWeek: 7 },
        backlog: { enabled: false, sort: "{\"due\":-1}" },
        settings: { disableFilter: true },
    };
}

/** The form values of loadedPlanner(). */
function loadedFormValues(): IValues {
    return {
        _hid: "",
        entity: ENTITY_HID,
        dateField: DUE_HID,
        rankField: RANK_HID,
        pinField: PIN_HID,
        groupField: GROUP_HID,
        cardDisplay: DISPLAY_HID,
        editForm: FORM_HID,
        capacities: [
            { key: "people", label: "People", sumField: POINTS_HID, limit: { value: 420 } },
            {
                key: "machine",
                label: "Machine",
                sumField: POINTS_HID,
                limit: {
                    fromEntity: {
                        entity: LIMIT_ENTITY_HID,
                        dateField: LIMIT_DAY_HID,
                        valueField: LIMIT_VALUE_HID,
                        filter: "{\"_hid\":\"\",\"fields\":{\"kind\":{\"$eq\":\"machine\"}}}",
                    },
                },
            },
        ],
        range: { weeks: 6, hideWeekends: true, firstDayOfWeek: "7" },
        backlog: { enabled: false, sortField: DUE_HID, sortDirection: "desc" },
    } as unknown as IValues;
}

/** The form values with some keys changed, like the form sends them. */
function changed(patch: Record<string, unknown>): IValues {
    return { ...loadedFormValues(), ...patch } as unknown as IValues;
}

describe("plannerToFormValues", () => {
    it("gives hids for every loaded reference and the hid of the view entity", () => {
        expect(plannerToFormValues(loadedPlanner(), ENTITY)).toEqual(loadedFormValues());
    });

    it("gives the same values for a planner that holds hids", () => {
        const planner = {
            ...loadedPlanner(),
            dateField: DUE_HID,
            rankField: RANK_HID,
            pinField: PIN_HID,
            groupField: GROUP_HID,
            cardDisplay: DISPLAY_HID,
            editForm: FORM_HID,
            capacities: loadedFormValues().capacities,
        };

        expect(plannerToFormValues(planner, ENTITY)).toEqual(loadedFormValues());
    });

    it("shows the backlog and the weekend for a new planner and keeps the references empty", () => {
        expect(plannerToFormValues({ settings: {} }, ENTITY)).toEqual({
            _hid: "",
            entity: ENTITY_HID,
            range: { hideWeekends: false },
            backlog: { enabled: true },
        });
    });

    it("shows the backlog when it is not switched off", () => {
        expect(plannerToFormValues({ backlog: { enabled: true } }, ENTITY).backlog).toEqual({ enabled: true });
        expect(plannerToFormValues({ backlog: { sort: "" } }, ENTITY).backlog).toEqual({ enabled: true });
    });

    it("gives no sort field for a sort it can not show", () => {
        for (const sort of ["{\"due\":1,\"rank\":-1}", "{\"unknown\":1}", "not json", "[1]", "{}"]) {
            expect(plannerToFormValues({ backlog: { sort } }, ENTITY).backlog).toEqual({ enabled: true });
        }
    });

    it("gives an ascending sort for 1 and for any other positive direction", () => {
        expect(plannerToFormValues({ backlog: { sort: "{\"title\":1}" } }, ENTITY).backlog)
            .toEqual({ enabled: true, sortField: TITLE_HID, sortDirection: "asc" });
    });

    it("reads a direction written as a word", () => {
        const directionOf = (sort: string) => plannerToFormValues({ backlog: { sort } }, ENTITY).backlog;

        expect(directionOf("{\"title\":\"asc\"}")).toEqual({ enabled: true, sortField: TITLE_HID, sortDirection: "asc" });
        expect(directionOf("{\"title\":\"ascending\"}")).toEqual({ enabled: true, sortField: TITLE_HID, sortDirection: "asc" });
        expect(directionOf("{\"title\":\"desc\"}")).toEqual({ enabled: true, sortField: TITLE_HID, sortDirection: "desc" });
        expect(directionOf("{\"title\":\"descending\"}")).toEqual({ enabled: true, sortField: TITLE_HID, sortDirection: "desc" });
        expect(directionOf("{\"title\":0}")).toEqual({ enabled: true });
    });

    it("gives no first day of the week for a number that is no day", () => {
        for (const firstDayOfWeek of [0, 8, 2.5, "x"]) {
            expect(plannerToFormValues({ range: { firstDayOfWeek } }, ENTITY).range).toEqual({ hideWeekends: false });
        }
    });

    it("gives no entity without a view entity", () => {
        expect(plannerToFormValues({}, undefined)).toEqual({ _hid: "", range: { hideWeekends: false }, backlog: { enabled: true } });
    });

    it("leaves out a capacity limit that has no kind", () => {
        const values = plannerToFormValues({ capacities: [{ key: "a", label: "A", sumField: POINTS_HID, limit: {} }] }, ENTITY);

        expect(values.capacities).toEqual([{ key: "a", label: "A", sumField: POINTS_HID }]);
    });
});

describe("plannerFromFormValues", () => {
    it("gives no change for its own form values", () => {
        expect(plannerFromFormValues(loadedFormValues(), loadedPlanner(), ENTITY)).toBeUndefined();
        expect(plannerFromFormValues(plannerToFormValues({ settings: {} }, ENTITY), { settings: {} }, ENTITY)).toBeUndefined();
        const odd = { backlog: { enabled: true, sort: "{\"due\":1,\"rank\":-1}" } };
        expect(plannerFromFormValues(plannerToFormValues(odd, ENTITY), odd, ENTITY)).toBeUndefined();
    });

    it("writes a changed field as its hid and keeps every other key as it is", () => {
        const planner = loadedPlanner();

        const next = plannerFromFormValues(changed({ dateField: DUE_HID.replace("6b053bb8", "6b053bbd") }), planner, ENTITY);

        expect(next).toEqual({ ...planner, dateField: DUE_HID.replace("6b053bb8", "6b053bbd") });
        // The loaded objects of the other keys stay the same objects.
        expect(next?.capacities).toBe(planner.capacities);
        expect(next?.itemActions).toBe(planner.itemActions);
    });

    it("keeps the type of a picked date field hid", () => {
        const next = plannerFromFormValues(changed({ dateField: LIMIT_DAY_HID }), loadedPlanner(), ENTITY);

        expect(next?.dateField).toBe(LIMIT_DAY_HID);
    });

    it.each(["dateField", "rankField", "pinField", "groupField", "cardDisplay", "editForm"])("clears %s with an empty text", (key) => {
        const next = plannerFromFormValues(changed({ [key]: null }), loadedPlanner(), ENTITY);

        expect(next).toEqual({ ...loadedPlanner(), [key]: "" });
    });

    it("keeps a key the form did not send, for example while the field has an error", () => {
        const { rankField: _rank, range: _range, ...withoutKeys } = loadedFormValues();

        expect(plannerFromFormValues(withoutKeys as IValues, loadedPlanner(), ENTITY)).toBeUndefined();
    });

    it("writes all capacities as hids when one of them changed", () => {
        const capacities = loadedFormValues().capacities as Array<Record<string, unknown>>;
        const next = plannerFromFormValues(changed({ capacities: [{ ...capacities[0], label: "Team" }, capacities[1]] }), loadedPlanner(), ENTITY);

        expect(next?.capacities).toEqual([{ ...capacities[0], label: "Team" }, capacities[1]]);
        expect(next?.range).toEqual(loadedPlanner().range);
    });

    it("writes a new capacity with null for its empty keys and an empty limit as null", () => {
        const capacities = loadedFormValues().capacities as Array<Record<string, unknown>>;
        const next = plannerFromFormValues(changed({
            capacities: [...capacities, { key: "extra", label: "Extra", sumField: POINTS_HID, limit: {} }, { key: "more" }],
        }), loadedPlanner(), ENTITY);

        expect(next?.capacities).toEqual([
            ...capacities,
            { key: "extra", label: "Extra", sumField: POINTS_HID, limit: null },
            { key: "more", label: null, sumField: null, limit: null },
        ]);
    });

    it("sends every key of the capacity that moves up when the first one is removed", () => {
        // The api pairs capacities by index, so a key left out would come from the removed one.
        const next = plannerFromFormValues(changed({ capacities: [{ key: "machine", label: "Machine" }] }), loadedPlanner(), ENTITY);

        expect(next?.capacities).toEqual([{ key: "machine", label: "Machine", sumField: null, limit: null }]);
    });

    it("writes null for an emptied key, sum field, limit entity, limit day, limit value and filter", () => {
        const next = plannerFromFormValues(changed({
            capacities: [
                { key: "people", label: "People", limit: { value: 420 } },
                { label: "Machine", sumField: POINTS_HID, limit: { fromEntity: { filter: "" } } },
            ],
        }), loadedPlanner(), ENTITY);

        expect(next?.capacities).toEqual([
            { key: "people", label: "People", sumField: null, limit: { value: 420 } },
            {
                key: null,
                label: "Machine",
                sumField: POINTS_HID,
                limit: { fromEntity: { entity: null, dateField: null, valueField: null, filter: null } },
            },
        ]);
    });

    it("gives no change for its own values after a change wrote null", () => {
        const first = plannerFromFormValues(changed({
            capacities: [{ key: "people", label: "People" }],
            range: { hideWeekends: true },
        }), loadedPlanner(), ENTITY) ?? {};

        expect(plannerFromFormValues(plannerToFormValues(first, ENTITY), first, ENTITY)).toBeUndefined();
        expect(plannerToFormValues(first, ENTITY)).toEqual({
            ...loadedFormValues(),
            capacities: [{ key: "people", label: "People" }],
            range: { hideWeekends: true },
        });
    });

    it("writes a limit from records without a filter and a fixed limit of 0", () => {
        const next = plannerFromFormValues(changed({
            capacities: [
                { key: "a", label: "A", sumField: POINTS_HID, limit: { fromEntity: { entity: LIMIT_ENTITY_HID, dateField: LIMIT_DAY_HID, valueField: LIMIT_VALUE_HID } } },
                { key: "b", label: "B", sumField: POINTS_HID, limit: { value: 0 } },
            ],
        }), loadedPlanner(), ENTITY);

        expect(next?.capacities).toEqual([
            { key: "a", label: "A", sumField: POINTS_HID, limit: { fromEntity: { entity: LIMIT_ENTITY_HID, dateField: LIMIT_DAY_HID, valueField: LIMIT_VALUE_HID, filter: null } } },
            { key: "b", label: "B", sumField: POINTS_HID, limit: { value: 0 } },
        ]);
    });

    it("writes an empty list when every capacity was removed", () => {
        expect(plannerFromFormValues(changed({ capacities: null }), loadedPlanner(), ENTITY)?.capacities).toEqual([]);
        expect(plannerFromFormValues(changed({ capacities: [] }), loadedPlanner(), ENTITY)?.capacities).toEqual([]);
    });

    it("writes the days and keeps other keys of the range", () => {
        const planner = { ...loadedPlanner(), range: { weeks: 6, hideWeekends: true, firstDayOfWeek: 7, later: "kept" } };
        const values = plannerToFormValues(planner, ENTITY);

        const next = plannerFromFormValues({ ...values, range: { weeks: 2, hideWeekends: false, firstDayOfWeek: "3" } } as unknown as IValues, planner, ENTITY);

        expect(next?.range).toEqual({ weeks: 2, hideWeekends: false, firstDayOfWeek: 3, later: "kept" });
    });

    it("writes null for emptied weeks and first day of the week, so the save clears them", () => {
        const next = plannerFromFormValues(changed({ range: { hideWeekends: true } }), loadedPlanner(), ENTITY);

        expect(next?.range).toEqual({ weeks: null, hideWeekends: true, firstDayOfWeek: null });
    });

    it("writes null only for the emptied day key the range had", () => {
        const weeksOnly = { ...loadedPlanner(), range: { weeks: 6, hideWeekends: true } };
        const dayOnly = { ...loadedPlanner(), range: { hideWeekends: true, firstDayOfWeek: 7 } };

        expect(plannerFromFormValues(changed({ range: { hideWeekends: true } }), weeksOnly, ENTITY)?.range)
            .toEqual({ weeks: null, hideWeekends: true });
        expect(plannerFromFormValues(changed({ range: { hideWeekends: true } }), dayOnly, ENTITY)?.range)
            .toEqual({ hideWeekends: true, firstDayOfWeek: null });
    });

    it("writes no null for a day key the range never had", () => {
        const planner = { ...loadedPlanner(), range: { hideWeekends: true } };

        const next = plannerFromFormValues(changed({ range: { hideWeekends: false } }), planner, ENTITY);

        expect(next?.range).toEqual({ hideWeekends: false });
    });

    it("writes a switched backlog and keeps its sort", () => {
        const next = plannerFromFormValues(changed({ backlog: { enabled: true, sortField: DUE_HID, sortDirection: "desc" } }), loadedPlanner(), ENTITY);

        expect(next?.backlog).toEqual({ enabled: true, sort: "{\"due\":-1}" });
    });

    it("writes the sort as the JSON sort of the field key", () => {
        const sortOf = (sortField: unknown, sortDirection: unknown) => {
            const next = plannerFromFormValues(changed({ backlog: { enabled: false, sortField, sortDirection } }), loadedPlanner(), ENTITY);
            return (next?.backlog as Record<string, unknown> | undefined)?.sort;
        };

        expect(sortOf(TITLE_HID, "asc")).toBe("{\"title\":1}");
        expect(sortOf(TITLE_HID, "desc")).toBe("{\"title\":-1}");
        expect(sortOf(TITLE_HID, null)).toBe("{\"title\":1}");
        expect(sortOf(DUE_HID, "asc")).toBe("{\"due\":1}");
        expect(sortOf(null, "desc")).toBe("");
    });

    it("keeps a sort it can not show while only the direction changes", () => {
        const planner = { backlog: { sort: "{\"due\":1,\"rank\":-1}" } };
        const values = plannerToFormValues(planner, ENTITY);

        const next = plannerFromFormValues({ ...values, backlog: { enabled: true, sortDirection: "desc" } } as unknown as IValues, planner, ENTITY);

        expect(next).toBeUndefined();
    });

    it("keeps the sort when the picked field is no field of the view entity", () => {
        const next = plannerFromFormValues(changed({ backlog: { enabled: false, sortField: LIMIT_DAY_HID, sortDirection: "asc" } }), loadedPlanner(), ENTITY);

        expect(next).toBeUndefined();
    });

    it("never writes the entity of the form into the planner", () => {
        const next = plannerFromFormValues(changed({ entity: LIMIT_ENTITY_HID, rankField: POINTS_HID }), loadedPlanner(), ENTITY);

        expect(next).toEqual({ ...loadedPlanner(), rankField: POINTS_HID });
        expect(next).not.toHaveProperty("entity");
    });
});
