import type { IMigrationOperationParams, MigrationAction } from 'herp-types';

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
    addField?(params: IMigrationOperationParams): Promise<void>;
    removeField?(params: IMigrationOperationParams): Promise<void>;
    renameField?(params: IMigrationOperationParams): Promise<void>;
    changeFieldType?(params: IMigrationOperationParams): Promise<void>;
    setDefault?(params: IMigrationOperationParams): Promise<void>;

    // --- Layout2 operations ---

    ensureLayout2?(params: IMigrationOperationParams): Promise<void>;
    removeLayout2?(params: IMigrationOperationParams): Promise<void>;

    // --- Free-form ---

    script?(params: IMigrationOperationParams): Promise<void>;
}
