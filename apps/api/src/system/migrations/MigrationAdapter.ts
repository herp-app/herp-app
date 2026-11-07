import type { IMigrationOperationParams, MigrationAction , ConfigChangeKind } from 'herp-types';

/**
 * @file The contract of a migration adapter: the actions it supports, what an operation would
 * change, and how it runs one — the method named like the action, or `run` for the actions of the
 * config types in ConfigTypeRegistry.
 */

/** Runs one operation of an action with its params. */
export type MigrationOperationHandler = (params: IMigrationOperationParams) => Promise<void>;

/**
 * One optional method per action, named like it (`renameEntity`, `removeField`, `databaseScript`, …):
 * the executor dispatches every action an adapter supports by this name, unless `run` takes it.
 */
export type MigrationActionMethods = { [Action in MigrationAction]?: MigrationOperationHandler };

/**
 * Interface that every migration adapter must implement.
 * Each adapter handles migration operations for its own storage layer
 * (e.g. YAML config files, MongoDB, PostgreSQL).
 */
export default interface MigrationAdapter extends MigrationActionMethods {

    /** Unique name of this adapter (e.g. "config", "mongodb") */
    readonly name: string;

    /** Returns true if this adapter can handle the given action */
    supports(action: MigrationAction): boolean;

    /**
     * Optional. What this operation would do to the state it names.
     *
     * Two things hang on it. A migration whose every operation is `unchanged` is never written, so
     * a re-install leaves no trail of empty migrations. And a review can say which of the objects a
     * package delivers would actually be touched — the reason it answers a kind and not a boolean.
     *
     * An adapter that does not implement it makes no claim: the answer is `unknown`, never
     * "nothing".
     */
    changeKind?(action: MigrationAction, params: IMigrationOperationParams): Promise<ConfigChangeKind>;

    /**
     * Optional single entry for the `ensure<Type>` / `remove<Type>` of a config type registered in
     * ConfigTypeRegistry: an adapter that has it runs those here instead of in the method named
     * like the action. Every other action keeps the by-name dispatch.
     */
    run?(action: MigrationAction, params: IMigrationOperationParams): Promise<void>;
}
