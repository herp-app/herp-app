import type { IEntity, IValues } from "herp-types";
import isEqual from "lodash/isEqual";
import { getHid } from "../../../../../utils/helper";
import type { PlannerSortDirection } from "./plannerFormSchema";

/**
 * @file The mapping between viewType.planner and the values of the planner editor form
 * (plannerFormSchema.ts). The form holds hids. The configuration can hold loaded objects, as the
 * api sends them. A key the user did not change keeps its old value, also a loaded object, so a
 * round trip without a change gives no change. The backlog sort is a JSON sort in the
 * configuration and a field with a direction in the form. The api update keeps a key that is left
 * out and pairs capacities by their index. So an emptied key below the top level is written as
 * null, and a changed capacity list is written with every key of every capacity.
 */

/** The keys of the planner that hold one reference. */
const REFERENCE_KEYS = ["dateField", "rankField", "pinField", "groupField", "cardDisplay", "editForm"] as const;

type Plain = Record<string, unknown>;

function asPlain(value: unknown): Plain | undefined {
    return value && typeof value === "object" && !Array.isArray(value) ? value as Plain : undefined;
}

/** The hid of a reference, or undefined for an empty one. */
function hidOf(value: unknown): string | undefined {
    return getHid(value) || undefined;
}

/** A copy without the keys that have no value. */
function withoutEmpty(record: Plain): Plain {
    return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined));
}

/** The limit of a capacity with hids, or undefined when it has no kind. */
function limitToForm(limit: unknown): Plain | undefined {
    const record = asPlain(limit);
    const fromEntity = asPlain(record?.fromEntity);
    if (fromEntity) {
        const filter = typeof fromEntity.filter === "string" && fromEntity.filter !== "" ? fromEntity.filter : undefined;
        return {
            fromEntity: withoutEmpty({
                entity: hidOf(fromEntity.entity),
                dateField: hidOf(fromEntity.dateField),
                valueField: hidOf(fromEntity.valueField),
                filter,
            }),
        };
    }
    if (typeof record?.value === "number") return { value: record.value };
    return undefined;
}

/** A capacity with hids. The form and the configuration use this same shape. */
function capacityToForm(capacity: unknown): Plain {
    const record = asPlain(capacity) ?? {};
    return withoutEmpty({
        key: typeof record.key === "string" ? record.key : undefined,
        label: typeof record.label === "string" ? record.label : undefined,
        sumField: hidOf(record.sumField),
        limit: limitToForm(record.limit),
    });
}

function capacitiesToForm(capacities: unknown): Plain[] {
    return Array.isArray(capacities) ? capacities.map(capacityToForm) : [];
}

/** The limit as the save sends it. An empty key is null, so the save clears it. */
function limitToSave(limit: unknown): Plain | null {
    const record = asPlain(limit);
    const fromEntity = asPlain(record?.fromEntity);
    if (fromEntity) {
        return {
            fromEntity: {
                entity: fromEntity.entity ?? null,
                dateField: fromEntity.dateField ?? null,
                valueField: fromEntity.valueField ?? null,
                filter: fromEntity.filter ?? null,
            },
        };
    }
    return record && typeof record.value === "number" ? { value: record.value } : null;
}

/**
 * A capacity of the form as the save sends it, with every key. The api pairs capacities by their
 * index. A key left out would keep the value of the capacity that was at this place before.
 */
function capacityToSave(capacity: Plain): Plain {
    return {
        key: capacity.key ?? null,
        label: capacity.label ?? null,
        sumField: capacity.sumField ?? null,
        limit: limitToSave(capacity.limit),
    };
}

/** The days of the planner as the form shows them. The weekend switch is always on or off. */
function rangeToForm(range: unknown): Plain {
    const record = asPlain(range) ?? {};
    const weeks = typeof record.weeks === "number" && Number.isFinite(record.weeks) ? record.weeks : undefined;
    const day = Number(record.firstDayOfWeek);
    const firstDayOfWeek = record.firstDayOfWeek !== undefined && record.firstDayOfWeek !== null && Number.isInteger(day) && day >= 1 && day <= 7
        ? String(day)
        : undefined;
    return withoutEmpty({ weeks, hideWeekends: record.hideWeekends === true, firstDayOfWeek });
}

/** The key of a field of the entity, found by the hid of the field. */
function fieldKeyOf(entity: IEntity | undefined, fieldHid: string): string | undefined {
    const fields = asPlain(entity?.fields) ?? {};
    return Object.keys(fields).find((key) => hidOf(fields[key]) === fieldHid);
}

function directionOf(value: unknown): PlannerSortDirection | undefined {
    if (typeof value === "number" && value !== 0) return value > 0 ? "asc" : "desc";
    if (value === "asc" || value === "ascending") return "asc";
    if (value === "desc" || value === "descending") return "desc";
    return undefined;
}

/**
 * The field and the direction of a JSON sort. A sort over more than one key, over a key that is no
 * field of the entity, or a text that is no sort gives nothing. The form can not show it.
 */
function sortToForm(sort: unknown, entity: IEntity | undefined): { sortField?: string; sortDirection?: PlannerSortDirection } {
    if (typeof sort !== "string" || sort === "") return {};
    let parsed: unknown;
    try {
        parsed = JSON.parse(sort);
    } catch {
        return {};
    }
    const record = asPlain(parsed);
    const keys = record ? Object.keys(record) : [];
    if (!record || keys.length !== 1) return {};
    const field = asPlain(asPlain(entity?.fields)?.[keys[0]]);
    const sortField = hidOf(field);
    const sortDirection = directionOf(record[keys[0]]);
    return sortField && sortDirection ? { sortField, sortDirection } : {};
}

function backlogToForm(backlog: unknown, entity: IEntity | undefined): Plain {
    const record = asPlain(backlog) ?? {};
    return { enabled: record.enabled !== false, ...sortToForm(record.sort, entity) };
}

/** The values of the planner editor form for a planner of the given view entity. */
export function plannerToFormValues(planner: Plain | undefined, entity: IEntity | undefined): IValues {
    const source = planner ?? {};
    const values: Plain = { _hid: "" };
    const entityHid = hidOf(entity);
    if (entityHid) values.entity = entityHid;
    for (const key of REFERENCE_KEYS) {
        const hid = hidOf(source[key]);
        if (hid) values[key] = hid;
    }
    if (Array.isArray(source.capacities)) values.capacities = capacitiesToForm(source.capacities);
    values.range = rangeToForm(source.range);
    values.backlog = backlogToForm(source.backlog, entity);
    return values as IValues;
}

/**
 * The range with the changed days. Keys the form does not know stay. An emptied day key the range
 * had is null, so the save clears it.
 */
function nextRange(range: unknown, formRange: Plain): Plain {
    const { weeks, hideWeekends: _hideWeekends, firstDayOfWeek, ...rest } = asPlain(range) ?? {};
    const cleared = (before: unknown): null | undefined => (before === undefined ? undefined : null);
    return withoutEmpty({
        ...rest,
        weeks: formRange.weeks ?? cleared(weeks),
        hideWeekends: formRange.hideWeekends,
        firstDayOfWeek: formRange.firstDayOfWeek === undefined ? cleared(firstDayOfWeek) : Number(formRange.firstDayOfWeek),
    });
}

/** The JSON sort for a changed sort field and direction, or undefined to keep the stored sort. */
function nextSort(form: Plain, previous: Plain, entity: IEntity | undefined): string | undefined {
    const sortField = hidOf(form.sortField);
    const sortDirection = form.sortDirection === "desc" || form.sortDirection === "asc" ? form.sortDirection : undefined;
    if (sortField === previous.sortField && sortDirection === previous.sortDirection) return undefined;
    if (!sortField) return previous.sortField ? "" : undefined;
    const key = fieldKeyOf(entity, sortField);
    if (!key) return undefined;
    return JSON.stringify({ [key]: sortDirection === "desc" ? -1 : 1 });
}

/**
 * The planner with the changes of the form values, or undefined when nothing changed.
 * A key the form did not send (a field with an error) keeps its value. A cleared reference becomes
 * an empty text, so the save does not keep the stored reference. The entity of the form is never written.
 */
export function plannerFromFormValues(formValues: IValues, planner: Plain, entity: IEntity | undefined): Plain | undefined {
    const form = formValues as unknown as Plain;
    const previous = plannerToFormValues(planner, entity) as unknown as Plain;
    const next: Plain = { ...planner };
    let changed = false;

    for (const key of REFERENCE_KEYS) {
        if (form[key] === undefined) continue;
        const picked = hidOf(form[key]);
        if (picked === previous[key]) continue;
        next[key] = picked ?? "";
        changed = true;
    }

    if (form.capacities !== undefined) {
        const capacities = capacitiesToForm(form.capacities);
        if (!isEqual(capacities, previous.capacities ?? [])) {
            next.capacities = capacities.map(capacityToSave);
            changed = true;
        }
    }

    const formRange = asPlain(form.range);
    if (formRange) {
        const range = rangeToForm(formRange);
        if (!isEqual(range, previous.range)) {
            next.range = nextRange(planner.range, range);
            changed = true;
        }
    }

    const formBacklog = asPlain(form.backlog);
    if (formBacklog) {
        const previousBacklog = previous.backlog as Plain;
        const backlog: Plain = { ...(asPlain(planner.backlog) ?? {}) };
        let backlogChanged = false;
        const enabled = formBacklog.enabled !== false;
        if (enabled !== previousBacklog.enabled) {
            backlog.enabled = enabled;
            backlogChanged = true;
        }
        const sort = nextSort(formBacklog, previousBacklog, entity);
        if (sort !== undefined) {
            backlog.sort = sort;
            backlogChanged = true;
        }
        if (backlogChanged) {
            next.backlog = backlog;
            changed = true;
        }
    }

    return changed ? next : undefined;
}
