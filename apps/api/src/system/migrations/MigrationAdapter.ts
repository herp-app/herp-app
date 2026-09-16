import type { IMigrationOperationParams, MigrationAction , ConfigChangeKind } from 'herp-types';

/**
 * Interface that every migration adapter must implement.
 * Each adapter handles migration operations for its own storage layer
 * (e.g. YAML config files, MongoDB, PostgreSQL).
 */
export default interface MigrationAdapter {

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

    // --- Bundle operations ---

    ensureBundle?(params: IMigrationOperationParams): Promise<void>;
    removeBundle?(params: IMigrationOperationParams): Promise<void>;

    // --- Entity operations ---

    ensureEntity?(params: IMigrationOperationParams): Promise<void>;
    createEntity?(params: IMigrationOperationParams): Promise<void>;
    removeEntity?(params: IMigrationOperationParams): Promise<void>;
    renameEntity?(params: IMigrationOperationParams): Promise<void>;

    // --- Field operations ---

    ensureField?(params: IMigrationOperationParams): Promise<void>;
    ensureFieldInEntity?(params: IMigrationOperationParams): Promise<void>;
    addField?(params: IMigrationOperationParams): Promise<void>;
    removeField?(params: IMigrationOperationParams): Promise<void>;
    renameField?(params: IMigrationOperationParams): Promise<void>;
    changeFieldType?(params: IMigrationOperationParams): Promise<void>;
    setDefault?(params: IMigrationOperationParams): Promise<void>;

    // --- Layout operations ---

    ensureLayout?(params: IMigrationOperationParams): Promise<void>;
    removeLayout?(params: IMigrationOperationParams): Promise<void>;

    // --- LayoutEmbedded operations ---

    ensureLayoutEmbedded?(params: IMigrationOperationParams): Promise<void>;
    removeLayoutEmbedded?(params: IMigrationOperationParams): Promise<void>;

    // --- FieldWidgetType operations (app-provided widget types) ---

    ensureFieldWidgetType?(params: IMigrationOperationParams): Promise<void>;
    removeFieldWidgetType?(params: IMigrationOperationParams): Promise<void>;

    // --- Free-form ---

    script?(params: IMigrationOperationParams): Promise<void>;
}
