import type { IFieldMigrationDecision, IFilter } from 'herp-types';

/**
 * @file The data-migration decisions a designer save asks for a field change, as drafts before
 * the operator chose, and their wire form.
 */

/**
 * A detected field mutation that needs a data-migration decision, before the user picks a strategy.
 * `_fieldHid` joins the draft back to its field op at save time; `fieldType` lets the review UI
 * render the default value with the field's own widget. Choice fields (`strategy`/`convert`/
 * `backfill`/`value`/`branches`) are optional until the user chooses.
 */
export type DraftFieldMigration = { _fieldHid: string; entity: string; fieldType?: string } & (
    | { kind: 'rename'; field: string; from: string; to: string; strategy?: 'move' | 'drop' }
    | { kind: 'changeType'; field: string; fromType: string; toType: string; convert?: 'toString' | 'toNumber' | 'toBoolean' | 'toDate' | 'keep' | 'drop' }
    | { kind: 'setDefault'; field: string; value?: unknown; branches?: Array<{ filter: IFilter; value: unknown }>;
        /**
         * What to do about the records that hold no value. `fill` writes one into them, `optional`
         * takes the requirement away instead so they are valid as they are, `none` leaves them
         * incomplete. Only `fill` produces anything for the API — `optional` is resolved before the
         * save by making the field optional, which is why it never becomes a decision.
         */
        strategy?: 'fill' | 'optional' | 'none';
        /** The field is being created, not changed. Web-only: the save gate uses it to drop the
         *  question when the entity holds no records yet, and it never reaches the wire. */
        isNewField?: boolean;
        /** The field is optional already, so `optional` is no choice. Web-only. */
        optionalField?: boolean }
    | { kind: 'remove'; field: string; strategy?: 'drop' | 'keep' }
);

/** Resolve a (user-decided) draft into the wire decision, defaulting any unset choice. */
export function toDecision(draft: DraftFieldMigration): IFieldMigrationDecision {
    switch (draft.kind) {
        case 'rename':
            return { kind: 'rename', entity: draft.entity, field: draft.field, from: draft.from, to: draft.to, strategy: draft.strategy ?? 'move' };
        case 'changeType':
            return { kind: 'changeType', entity: draft.entity, field: draft.field, fromType: draft.fromType, toType: draft.toType, convert: draft.convert ?? 'keep' };
        case 'setDefault':
            return { kind: 'setDefault', entity: draft.entity, field: draft.field, backfill: draft.strategy === 'fill', value: draft.value, branches: draft.branches };
        case 'remove':
            return { kind: 'remove', entity: draft.entity, field: draft.field, strategy: draft.strategy ?? 'drop' };
    }
}
