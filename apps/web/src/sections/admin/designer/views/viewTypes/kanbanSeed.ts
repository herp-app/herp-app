import type { IValues, IViewKanban } from 'herp-types';
import type { IViewTypeSeed, IViewTypeSeedContext } from '../viewTypeEditors';
import { appendKanbanFieldsToEntity, buildKanbanFields } from '../kanbanFieldFactory';

/**
 * @file The start shape of a kanban view. A kanban needs a column field and a weight field on its
 * entity. It takes the fields the entity already has. The missing ones are staged for the next save.
 */

/**
 * A kanban needs two entity fields, an enumeration for the columns and a number for the order.
 * A field the entity already has is used again. A missing one is created with the next save.
 * Who needs another shape can edit the yml afterwards.
 */
export function seedKanban({ view, pushChange }: IViewTypeSeedContext): IViewTypeSeed<'kanban'> {
    // Re-use any existing kanban-shaped fields on the entity
    // before allocating fresh ones. Two scenarios benefit:
    //   1. A prior save partially succeeded (field POST went
    //      through, view PUT failed) — the field exists on the
    //      server. Re-creating it would trigger
    //      `The Field <name> can not be created. The field
    //      already exists.`
    //   2. The user toggled kanban → table → kanban; the
    //      factory's tempHids would each save a duplicate.
    const seed = view.name || 'kanban';
    const columnsFieldName = `${seed}Column`;
    const weightFieldName = `${seed}Weight`;
    const entityFields = view.entity?.fields as undefined | Record<string, unknown>;
    const existingColumns = entityFields?.[columnsFieldName];
    const existingWeight = entityFields?.[weightFieldName];

    const factory = buildKanbanFields(view.entity, seed);
    const columnsField = (existingColumns && typeof existingColumns === 'object' && '_hid' in existingColumns
        ? existingColumns
        : factory.columnsField) as typeof factory.columnsField;
    const weightField = (existingWeight && typeof existingWeight === 'object' && '_hid' in existingWeight
        ? existingWeight
        : factory.weightField) as typeof factory.weightField;

    if (!existingColumns) {
        pushChange({
            type: 'field',
            op: { kind: 'create', tempHid: factory.columnsField._hid, data: factory.columnsField as unknown as IValues },
        });
    }
    if (!existingWeight) {
        pushChange({
            type: 'field',
            op: { kind: 'create', tempHid: factory.weightField._hid, data: factory.weightField as unknown as IValues },
        });
    }
    // Only mutate the entity copy when at least one field is
    // brand-new; otherwise the existing entity already has the
    // right shape.
    const newFieldAdded = !existingColumns || !existingWeight;
    // Hand the *resolved* fields (existing-or-factory) to the
    // appender — passing the raw factory would clobber an
    // existing real-hid field with a fresh tempHid one in the
    // partial-recovery path (scenario #1 above).
    const nextEntity = newFieldAdded
        ? appendKanbanFieldsToEntity(
            view.entity,
            columnsField as unknown as { name: string } & Record<string, unknown>,
            weightField as unknown as { name: string } & Record<string, unknown>,
        )
        : view.entity;
    // Push an entity:update so the new fields actually land on
    // the entity's `fields` map server-side. Without this the
    // `field:create` POSTs succeed (the field documents are
    // persisted) but the entity yml never references them, so
    // a fresh fetch can't resolve the kanban column / weight
    // bindings. The save loop runs fields before entity (per
    // SAVE_ORDER), so by the time this op fires the tempHids
    // have been rotated to real hids and the entity.fields map
    // serialises clean hid strings via the `flatten:true` path
    // on `REFERENCES.entity`.
    if (newFieldAdded && view.entity?._hid) {
        pushChange({
            type: 'entity',
            op: {
                kind: 'update',
                hid: String(view.entity._hid),
                data: nextEntity as unknown as IValues,
            },
        });
    }
    return {
        viewType: {
            kanban: {
                columns: columnsField,
                weight: weightField,
                // cardDisplay + editForm are set later in the
                // sidebar (KanbanBindingsEditor). Cast through unknown
                // so the IView type doesn't reject the in-flight
                // shape with the optional refs missing.
            } as unknown as IViewKanban,
        },
        entity: nextEntity,
    };
}
