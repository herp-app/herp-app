import type { IFilter } from './IFilter.js';

/**
 * A data-migration decision a user makes in the designer when changing an entity field.
 *
 * Captured at the save gate, held with the unsaved change, and transmitted + executed (as a
 * run-once migration) only on real persist. One decision per detected field mutation, discriminated
 * by `kind`. The web side produces these; the API maps each to a migration operation.
 */
export type IFieldMigrationDecision =
    | {
        kind: 'rename';
        entity: string;
        field: string;
        from: string;
        to: string;
        /** move = rename the stored key (keep values); drop = discard the old values. */
        strategy: 'move' | 'drop';
    }
    | {
        kind: 'changeType';
        entity: string;
        field: string;
        fromType: string;
        toType: string;
        /** convert casts existing values; keep leaves them untouched; drop clears them. */
        convert: 'toString' | 'toNumber' | 'toBoolean' | 'toDate' | 'keep' | 'drop';
    }
    | {
        kind: 'setDefault';
        entity: string;
        field: string;
        /** Whether to backfill existing records (false = only the config default for new records). */
        backfill: boolean;
        /** The fill value — the "default at the end" of the cascade. */
        value: unknown;
        /**
         * Ordered switch-cascade of conditional overrides: for each empty record, the first branch
         * whose `filter` matches wins; records matched by no branch get `value`.
         */
        branches?: Array<{ filter: IFilter; value: unknown }>;
    }
    | {
        kind: 'remove';
        entity: string;
        field: string;
        /** drop unsets the values from records; keep leaves them orphaned. */
        strategy: 'drop' | 'keep';
    };
