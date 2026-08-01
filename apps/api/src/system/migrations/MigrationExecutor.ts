import type { IMigration, IMigrationOperation, IMigrationOperationEvent } from 'herp-types';
import type MigrationAdapter from './MigrationAdapter.js';
import MigrationTracker from './MigrationTracker.js';
import { consoleLog, consoleError } from '../utils/helper.js';

/** Reports each operation of a running migration. Optional — nothing depends on being observed. */
export type MigrationProgress = (event: IMigrationOperationEvent) => void;

/** What an operation touches, condensed into one readable fragment. */
function describeTarget(operation: IMigrationOperation): string {
    const params = operation.params as Record<string, unknown>;
    return [params.entity, params.name ?? params.field, params.key, params.language]
        .filter(Boolean)
        .map(String)
        .join(' · ');
}

/**
 * Executes migrations by running each operation through all registered adapters.
 * Coordinates the order: for each operation, ConfigAdapter runs first, then DB adapters.
 */
class MigrationExecutor {

    private _adapters: MigrationAdapter[] = [];
    private _tracker: MigrationTracker;

    constructor(tracker: MigrationTracker) {
        this._tracker = tracker;
    }

    /**
     * Registers an adapter. Adapters are called in registration order.
     * Register ConfigAdapter first, then DB adapters.
     */
    public registerAdapter(adapter: MigrationAdapter): void {
        this._adapters.push(adapter);
        consoleLog(`Migration adapter registered: ${adapter.name}`);
    }


    /**
     * Returns all registered adapters.
     */
    public getAdapters(): MigrationAdapter[] {
        return [...this._adapters];
    }


    /**
     * Executes a list of migrations in order.
     * Each migration's operations are run through all adapters.
     * On failure, the migration is marked as failed and execution stops.
     *
     * @returns The number of migrations successfully applied
     */
    public async execute(migrations: IMigration[], onOperation?: MigrationProgress): Promise<number> {
        let appliedCount = 0;

        for (const migration of migrations) {
            try {
                await this._executeMigration(migration, onOperation);
                await this._tracker.markApplied(migration);
                appliedCount++;
            } catch (error) {
                const errorMessage = error instanceof Error ? error.message : String(error);
                consoleError(`Migration failed: ${migration._mid} - ${errorMessage}`);
                await this._tracker.markFailed(migration, errorMessage);
                throw new Error(
                    `Migration ${migration._mid} (${migration.label}) failed: ${errorMessage}`,
                );
            }
        }

        return appliedCount;
    }


    /**
     * Checks if any of the given operations would produce actual changes.
     * Only adapters that implement hasChanges participate in the check.
     * Adapters without hasChanges are skipped (they don't drive change detection).
     */
    public async wouldOperationsChange(operations: IMigration['operations']): Promise<boolean> {
        for (const { action, params } of operations) {
            for (const adapter of this._adapters) {
                if (!adapter.supports(action)) continue;
                if (typeof adapter.hasChanges !== 'function') continue;

                if (await adapter.hasChanges(action, params)) return true;
            }
        }
        return false;
    }


    /**
     * Executes a single migration through all adapters.
     */
    /**
     * Run operations without wrapping them in a migration.
     *
     * For state a caller already holds in another form — a service delivers its bundle as config
     * files, and writing a migration for the operations derived from them would persist the same
     * information twice, in a file that then competes with the config tree for being the truth.
     * Nothing to track either: without a file on disk there is nothing a later boot could re-apply.
     */
    public async applyOperations(operations: IMigration['operations'], onOperation?: MigrationProgress): Promise<void> {
        await this._runOperations(operations, undefined, onOperation);
    }


    private async _executeMigration(migration: IMigration, onOperation?: MigrationProgress): Promise<void> {
        consoleLog(`Executing migration: ${migration._mid} (${migration.label})`);
        await this._runOperations(migration.operations, migration._sourcePath, onOperation);
    }


    private async _runOperations(
        operations: IMigration['operations'],
        sourcePath: string | undefined,
        onOperation?: MigrationProgress,
    ): Promise<void> {
        const total = operations.length;

        for (const [position, operation] of operations.entries()) {
            const { action } = operation;
            // Forward the migration source path so adapters can resolve
            // relative file references (e.g. databaseScript.scriptPath).
            const params = { ...operation.params, _sourcePath: sourcePath };
            const progress = { index: position + 1, total, action, target: describeTarget(operation) };

            try {
                for (const adapter of this._adapters) {
                    if (!adapter.supports(action)) continue;

                    const handler = adapter[action];
                    if (typeof handler !== 'function') {
                        throw new Error(
                            `Adapter "${adapter.name}" claims to support "${action}" but has no implementation`,
                        );
                    }

                    try {
                        await handler.call(adapter, params);
                    } catch (error) {
                        const msg = error instanceof Error ? error.message : String(error);
                        throw new Error(
                            `Adapter "${adapter.name}" failed on action "${action}": ${msg}`,
                        );
                    }
                }
            } catch (error) {
                // Report before rethrowing: the migration stops here, and an observer that only
                // learns about successes would show the run as silently stalling.
                onOperation?.({
                    ...progress,
                    status: 'failed',
                    error: error instanceof Error ? error.message : String(error),
                });
                throw error;
            }

            onOperation?.({ ...progress, status: 'done' });
        }
    }
}

export default MigrationExecutor;
