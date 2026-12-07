import type { IValues } from "../../fields/BaseCollection.js";
import type { ISchema } from "../../schemas/ISchema.js";
import { PLANNER_MAX_WEEKS } from "herp-types";
import Schema from "../../schemas/Schema.js";
import { ValidationMode } from "../../schemas/ISchema.js";
import { plannerSchema } from "./ViewPlanner.js";

/**
 * @file Specs of the planner view type schema. Field references keep their typed hid
 * (Field__dateOnly.<hex>), and only the allowed field types are taken. A hid of another type is
 * refused and never rewritten to the referenced type. The limit of a capacity
 * is a block with exactly one kind, a fixed value or a limit entity. The window has a cap.
 */

const DATE_ONLY = "Field__dateOnly.6b052fd6ec8443462756cd4f";
const DATE = "Field__date.6b052fd63090d981c0983c07";
const RANK = "Field__number.6b052fd6ccdeae33817bc12d";
const PIN = "Field__boolean.6b052fd716205784de011a3f";
const GROUP = "Field__enumeration.6b052fd7c71ae28d26b88986";
const POINTS = "Field__number.6b052fd779ea140f37ca9a02";
const LIMIT_ENTITY = "Entity.6b052fd758f936e5390a194e";
const DISPLAY = "Display.6b052fd70f391b2edb9350b1";
const STRING = "Field__string.6b052fd84840f2ab99cb476a";

const schema = () => new Schema("PlannerSpec").load({ planner: plannerSchema } as ISchema);

const build = (planner: Record<string, unknown>, validationMode: ValidationMode = ValidationMode.create) =>
    schema().build({ planner } as IValues, undefined, { validationMode }).values.planner as Record<string, unknown>;

const minimal = { dateField: DATE_ONLY, rankField: RANK, cardDisplay: DISPLAY };

describe("planner view type schema", () => {

    it("stores the typed hids of the fields unchanged", () => {
        const planner = build({ ...minimal, pinField: PIN, groupField: GROUP });

        expect(planner.dateField).toBe(DATE_ONLY);
        expect(planner.rankField).toBe(RANK);
        expect(planner.pinField).toBe(PIN);
        expect(planner.groupField).toBe(GROUP);
        expect(planner.cardDisplay).toBe(DISPLAY);
    });

    it("takes a date field for the day", () => {
        expect(build({ ...minimal, dateField: DATE }).dateField).toBe(DATE);
    });

    it("refuses a day field that is no date field", () => {
        expect(() => build({ ...minimal, dateField: STRING })).toThrow();
    });

    it("takes a string, enumeration or reference field for the groups", () => {
        for (const groupField of [STRING, GROUP, "Field__reference.6b052fd811835cfa9601bd20"]) {
            expect(build({ ...minimal, groupField }).groupField).toBe(groupField);
        }
    });

    it("refuses a group field of a wrong type", () => {
        expect(() => build({ ...minimal, groupField: DATE_ONLY })).toThrow();
        expect(() => build({ ...minimal, groupField: RANK })).toThrow();
    });

    const withCapacity = (sumField: string, valueField: string) => ({
        ...minimal,
        capacities: [{ key: "people", label: "People", sumField, limit: { fromEntity: { entity: LIMIT_ENTITY, dateField: DATE, valueField } } }],
    });

    it.each<[string, Record<string, unknown>]>([
        ["rank field", { ...minimal, rankField: STRING }],
        ["pin field", { ...minimal, pinField: RANK }],
        ["sum field", withCapacity(STRING, POINTS)],
        ["limit value field", withCapacity(POINTS, DATE)],
    ])("refuses a %s of another type instead of rewriting its hid", (_name, planner) => {
        expect(() => build(planner)).toThrow();
    });

    it("refuses a field of another type also when the designer saves", () => {
        expect(() => build({ rankField: STRING }, ValidationMode.update)).toThrow();
    });

    it("needs the day, the rank and the card display when it is created", () => {
        expect(() => build({ rankField: RANK, cardDisplay: DISPLAY })).toThrow();
        expect(() => build({ dateField: DATE_ONLY, cardDisplay: DISPLAY })).toThrow();
        expect(() => build({ dateField: DATE_ONLY, rankField: RANK })).toThrow();
    });

    it("lets the designer save a planner before its fields are picked", () => {
        expect(build({ backlog: { enabled: true } }, ValidationMode.update)).toEqual({ backlog: { enabled: true } });
    });

    it("takes a fixed limit and a limit from another entity", () => {
        const planner = build({
            ...minimal,
            capacities: [
                { key: "machine", label: "Machine", sumField: POINTS, limit: { value: 420 } },
                {
                    key: "people",
                    label: "People",
                    sumField: POINTS,
                    limit: { fromEntity: { entity: LIMIT_ENTITY, dateField: DATE, valueField: POINTS, filter: "{\"pot\":{\"$eq\":\"people\"}}" } },
                },
            ],
        });
        const capacities = planner.capacities as Array<Record<string, unknown>>;

        expect(capacities[0]).toEqual({ key: "machine", label: "Machine", sumField: POINTS, limit: { value: 420 } });
        expect(capacities[1].limit).toEqual({
            fromEntity: { entity: LIMIT_ENTITY, dateField: DATE, valueField: POINTS, filter: "{\"pot\":{\"$eq\":\"people\"}}" },
        });
    });

    it("takes a capacity without a limit", () => {
        const planner = build({ ...minimal, capacities: [{ key: "people", label: "People", sumField: POINTS }] });
        expect(planner.capacities).toEqual([{ key: "people", label: "People", sumField: POINTS }]);
    });

    it("refuses a limit with both kinds", () => {
        expect(() => build({
            ...minimal,
            capacities: [{ key: "people", label: "People", sumField: POINTS, limit: { value: 4, fromEntity: { entity: LIMIT_ENTITY, dateField: DATE, valueField: POINTS } } }],
        })).toThrow();
    });

    it("refuses a limit entity without its day or value field, and a limit day field that is no date", () => {
        const capacityWith = (fromEntity: Record<string, unknown>) => ({
            ...minimal,
            capacities: [{ key: "people", label: "People", sumField: POINTS, limit: { fromEntity } }],
        });
        expect(() => build(capacityWith({ entity: LIMIT_ENTITY, valueField: POINTS }))).toThrow();
        expect(() => build(capacityWith({ entity: LIMIT_ENTITY, dateField: DATE }))).toThrow();
        expect(() => build(capacityWith({ entity: LIMIT_ENTITY, dateField: STRING, valueField: POINTS }))).toThrow();
    });

    it("takes a limit entity without a filter", () => {
        const planner = build({
            ...minimal,
            capacities: [{ key: "people", label: "People", sumField: POINTS, limit: { fromEntity: { entity: LIMIT_ENTITY, dateField: DATE_ONLY, valueField: POINTS } } }],
        });
        const capacities = planner.capacities as Array<Record<string, unknown>>;

        expect(capacities[0].limit).toEqual({ fromEntity: { entity: LIMIT_ENTITY, dateField: DATE_ONLY, valueField: POINTS } });
    });

    it("refuses a limit from records without its entity", () => {
        expect(() => build({
            ...minimal,
            capacities: [{ key: "people", label: "People", sumField: POINTS, limit: { fromEntity: { dateField: DATE, valueField: POINTS } } }],
        })).toThrow();
    });

    it("refuses a fixed limit without a number", () => {
        expect(() => build({
            ...minimal,
            capacities: [{ key: "people", label: "People", sumField: POINTS, limit: { value: null } }],
        })).toThrow();
    });

    it("refuses a capacity without key, label or sum field", () => {
        expect(() => build({ ...minimal, capacities: [{ label: "People", sumField: POINTS }] })).toThrow();
        expect(() => build({ ...minimal, capacities: [{ key: "people", sumField: POINTS }] })).toThrow();
        expect(() => build({ ...minimal, capacities: [{ key: "people", label: "People" }] })).toThrow();
    });

    it("takes a window of up to the cap of weeks and refuses more", () => {
        const range = { weeks: PLANNER_MAX_WEEKS, hideWeekends: true, firstDayOfWeek: 7 };
        expect(build({ ...minimal, range }).range).toEqual(range);
        expect(() => build({ ...minimal, range: { weeks: PLANNER_MAX_WEEKS + 1 } })).toThrow();
        expect(() => build({ ...minimal, range: { weeks: 0 } })).toThrow();
    });

    it("takes only ISO week days for the first day of the week", () => {
        expect(build({ ...minimal, range: { firstDayOfWeek: 1 } }).range).toEqual({ firstDayOfWeek: 1 });
        expect(() => build({ ...minimal, range: { firstDayOfWeek: 0 } })).toThrow();
        expect(() => build({ ...minimal, range: { firstDayOfWeek: 8 } })).toThrow();
    });

    it("keeps the backlog, the actions, the edit form and the block settings", () => {
        const planner = build({
            ...minimal,
            backlog: { enabled: false, sort: "{\"dueDate\":1}" },
            itemActions: ["Menu.6b052fd811835cfa9601bd20"],
            editForm: "Form.6b052fd886f436948499010b",
            settings: { disableFilter: true },
        });

        expect(planner.backlog).toEqual({ enabled: false, sort: "{\"dueDate\":1}" });
        expect(planner.itemActions).toEqual(["Menu.6b052fd811835cfa9601bd20"]);
        expect(planner.editForm).toBe("Form.6b052fd886f436948499010b");
        expect(planner.settings).toEqual({ disableFilter: true });
    });

    it("takes a backlog with only a sort or only the switch", () => {
        expect(build({ ...minimal, backlog: { sort: "{\"dueDate\":1}" } }).backlog).toEqual({ sort: "{\"dueDate\":1}" });
        expect(build({ ...minimal, backlog: { enabled: false } }).backlog).toEqual({ enabled: false });
    });

    it("binds the limit filter to the limit entity next to it and lets it use expressions", () => {
        const capacities = plannerSchema.fields.capacities as unknown as { items: { fields: { limit: { fields: { fromEntity: { fields: { filter: { fieldType: string; filterSchema: string; allowDataInput?: boolean } } } } } } } };
        const filter = capacities.items.fields.limit.fields.fromEntity.fields.filter;

        expect(filter.fieldType).toBe("filter");
        expect(filter.filterSchema).toBe("{{context(formValues:./entity)}}");
        // The filter may hold expressions, for example a pot from the context.
        expect(filter.allowDataInput).toBe(true);
    });
});
