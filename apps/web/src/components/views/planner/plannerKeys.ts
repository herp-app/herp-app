import type { IEntity, IField } from "herp-types";
import { getHid } from "../../../utils/helper";
import { fieldKeyOf } from "../viewQueryHelpers";

/**
 * @file Finds the keys of the planner fields in the records. The view config holds a field as a
 * loaded object or, per decision D2, only as a typed hid ("Field__dateOnly.<hex>"). Both are looked
 * up in the entity by hid, so two fields with the same name stay apart. The setup is undefined when
 * the planner can not work (no date or rank field, or a date field of another type), so the view
 * shows a hint and loads nothing. No React here.
 */

/** The field types the planner can put a record on a day with. */
export type PlannerDateFieldType = "date" | "dateOnly";

/** The keys of the planner fields in the records of the entity. */
export interface IPlannerKeys {
    dateKey: string;
    rankKey: string;
    pinKey?: string;
    groupKey?: string;
}

/** A configured field found in the entity. */
export interface IPlannerField {
    /** The key the entity keeps the field under. */
    key: string;
    /** The field type, from the field object or else from the type part of the hid. */
    fieldType?: string;
    /** The loaded field object, when the entity or the config has one. */
    field?: IField;
}

/** What a planner needs from its config to load and to write. */
export interface IPlannerSetup {
    keys: IPlannerKeys;
    dateFieldType: PlannerDateFieldType;
    /**
     * Whether the date field is optional. A required date field gives no backlog, because the api
     * drops `$exists` for it and the backlog would show every record. Undefined when only the hid is known.
     */
    dateOptional?: boolean;
}

type FieldRef = unknown;

/** The field references of a planner config. Each can be a loaded field or a typed hid. */
export interface IPlannerFieldRefs {
    dateField?: FieldRef;
    rankField?: FieldRef;
    pinField?: FieldRef;
    groupField?: FieldRef;
}

function isFieldObject(value: unknown): value is IField {
    return !!value && typeof value === "object" && typeof (value as { name?: unknown }).name === "string";
}

/** The field type in a typed hid, "Field__dateOnly.a1" gives "dateOnly". */
function fieldTypeOfHid(hid: string): string | undefined {
    const type = hid.split(".")[0];
    return type.startsWith("Field__") ? type.slice("Field__".length) || undefined : undefined;
}

/**
 * Finds a configured field in the entity. A loaded field object always gives a key (by hid, then by
 * name, see fieldKeyOf). A hid alone gives a key only when the entity has a field with that hid.
 */
export function plannerFieldOf(entity: Partial<Pick<IEntity, "fields">> | undefined, ref: FieldRef): IPlannerField | undefined {
    if (isFieldObject(ref)) {
        return { key: fieldKeyOf(entity, ref), fieldType: ref.fieldType, field: ref };
    }
    const hid = getHid(ref);
    if (!hid || !entity?.fields) return undefined;
    const found = Object.entries(entity.fields).find(([, candidate]) => getHid(candidate) === hid);
    if (!found) return undefined;
    const [key, candidate] = found;
    const field = isFieldObject(candidate) ? candidate : undefined;
    return { key, fieldType: field?.fieldType ?? fieldTypeOfHid(hid), field };
}

/** The keys and the date type of a planner, or undefined when the planner can not work. */
export function plannerSetupOf(entity: Partial<Pick<IEntity, "fields">> | undefined, planner: IPlannerFieldRefs | undefined): IPlannerSetup | undefined {
    if (!planner) return undefined;
    const date = plannerFieldOf(entity, planner.dateField);
    const rank = plannerFieldOf(entity, planner.rankField);
    if (!date || !rank) return undefined;
    if (date.fieldType !== "date" && date.fieldType !== "dateOnly") return undefined;
    const keys: IPlannerKeys = { dateKey: date.key, rankKey: rank.key };
    const pin = plannerFieldOf(entity, planner.pinField);
    if (pin) keys.pinKey = pin.key;
    const group = plannerFieldOf(entity, planner.groupField);
    if (group) keys.groupKey = group.key;
    return {
        keys,
        dateFieldType: date.fieldType,
        dateOptional: date.field ? date.field.optional === true : undefined,
    };
}
