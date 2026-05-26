import type { IEntity, IFieldEnumeration, IFieldNumber, IValues } from 'herp-types';
import { newTempHid, type TempHid } from '../_shared/save/references';

/**
 * Build the two `IField` documents that a kanban view binds against:
 * - an enumeration field driving the columns
 * - a number field tracking per-card ordering weight
 *
 * Both are allocated fresh on viewType-pick (the user can't pick existing
 * fields — power users edit the yml manually). The returned tempHids are
 * the values the view's `viewType.kanban.columns` / `weight` should hold
 * until save rotates them to real hids.
 */
export interface KanbanFieldFactoryResult {
    columnsField: IFieldEnumeration & { _hid: TempHid };
    weightField: IFieldNumber & { _hid: TempHid };
}

export function buildKanbanFields(
    entity: IEntity,
    nameSeed: string = 'kanban',
): KanbanFieldFactoryResult {
    const bundle = entity.bundle;
    const columnsTemp = newTempHid('field');
    const weightTemp = newTempHid('field');

    // Kanban needs every content row to land in some column, so the
    // driver field is required and pre-seeded with the first item as
    // its default. `KanbanColumnItemsEditor` keeps `defaultValue` in
    // sync with the first key when the user adds / removes / reorders
    // items so the invariant survives editing.
    const defaultItems: Record<string, string> = {
        todo: 'To do',
        doing: 'In progress',
        done: 'Done',
    };
    const firstKey = Object.keys(defaultItems)[0];
    const columnsField = {
        _hid: columnsTemp,
        type: 'field',
        fieldType: 'enumeration',
        bundle,
        name: `${nameSeed}Column`,
        label: 'Column',
        optional: false,
        defaultValue: firstKey,
        items: defaultItems,
    } as unknown as IFieldEnumeration & { _hid: TempHid };

    // Auto-incrementing weight via the `index(...)` expression — same
    // pattern as existing ordering fields (`inquiryStatusWeight` etc.).
    // Without a default, brand-new cards have no weight, and the
    // kanban reorder query (`updateViewKanbanCard`) builds a filter
    // with `Number(undefined)` → NaN → schema rejects. Marking the
    // field `unique: true` keeps the index namespace from collapsing
    // two cards onto the same slot.
    const weightFieldName = `${nameSeed}Weight`;
    const weightField = {
        _hid: weightTemp,
        type: 'field',
        fieldType: 'number',
        bundle,
        name: weightFieldName,
        label: 'Weight',
        optional: false,
        defaultValue: `{{index(${weightFieldName})}}`,
        unique: true,
    } as unknown as IFieldNumber & { _hid: TempHid };

    return { columnsField, weightField };
}

/** Append the two fields onto the entity's `fields` map so the kanban
 *  view's references resolve when the runtime renders the preview. The
 *  entity object is treated as immutable; a fresh shallow copy is
 *  returned.
 *
 *  Accepts already-resolved field documents (factory-fresh OR existing
 *  ones loaded from the entity) so a partial-recovery path doesn't
 *  overwrite a real-hid field with a factory tempHid one. */
export function appendKanbanFieldsToEntity(
    entity: IEntity,
    columnsField: { name: string } & Record<string, unknown>,
    weightField: { name: string } & Record<string, unknown>,
): IEntity {
    const fields = { ...(entity.fields as unknown as Record<string, IValues>) };
    fields[columnsField.name] = columnsField as unknown as IValues;
    fields[weightField.name] = weightField as unknown as IValues;
    return { ...entity, fields: fields as unknown as IEntity['fields'] };
}
