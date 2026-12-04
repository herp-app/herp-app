import type { IMigration, IMigrationOperation, IMigrationOperationEvent, ConfigChangeKind, MigrationAction } from 'herp-types';
import type MigrationAdapter from './MigrationAdapter.js';
import type { MigrationOperationHandler } from './MigrationAdapter.js';
import MigrationTracker from './MigrationTracker.js';
import ConfigTypeRegistry from '../configTypes/ConfigTypeRegistry.js';
import { consoleLog, consoleError } from '../utils/helper.js';
import { forgetFeatureYmlsOfRun, withFeatureYmlsOfRun } from './configOperations/helpers.js';
import { FEATURE_TYPE } from 'herp-types';

/**
 * @file Runs migrations, and loose operations, through the registered adapters in registration
 * order (config first, then the data stores), marks migrations applied or failed, reports each
 * operation's progress and says what operations would change. An action of a config type
 * registered in ConfigTypeRegistry goes to an adapter's `run` when it has one, every other action
 * to the method named like it. Each run of operations (a migration, or one applyOperations call)
 * lets the feature lookup of the writers read the tree once (helpers.withFeatureYmlsOfRun), and an
 * `ensureFeature` or `removeFeature` makes it forget that read.
 */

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
 * How `adapter` runs `action`: through its `run` when the action belongs to a registered config
 * type and the adapter has one, otherwise through the method named like the action. Undefined
 * when that method is missing.
 */
function handlerOf(adapter: MigrationAdapter, action: MigrationAction, registered: boolean): MigrationOperationHandler | undefined {
    const run = adapter.run;
    if (registered && typeof run === 'function') {
        return (params) => run.call(adapter, action, params);
    }
    const method = adapter[action];
    return typeof method === 'function' ? (params) => method.call(adapter, params) : undefined;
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


    /** Whether any registered adapter would run this action — false means a typo'd or unknown one. */
    public supportsAction(action: IMigrationOperation['action']): boolean {
        return this._adapters.some((adapter) => adapter.supports(action));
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
     * What each of these operations would do, in the order they were given.
     *
     * An adapter that does not implement `changeKind` makes no claim about its actions, so those
     * come back `unknown` — the one answer that must never be confused with `unchanged`, since
     * treating "I cannot tell" as "nothing to do" is how an operation gets silently skipped.
     */
    public async classifyOperations(operations: IMigration['operations']): Promise<Array<ConfigChangeKind>> {
        const kinds: Array<ConfigChangeKind> = [];

        for (const { action, params } of operations) {
            const handlers = this._adapters.filter((adapter) => adapter.supports(action));

            // Nobody would run it, so it would do nothing. Different from an adapter that runs it
            // but cannot say what it does — that one is `unknown`, and `unknown` means "assume work".
            if (!handlers.length) {
                kinds.push('unchanged');
                continue;
            }

            // An adapter without changeKind runs the operation but makes no claim about it. Its
            // silence must never be outvoted by another adapter's "unchanged": the config yml
            // matching says nothing about the data work a second adapter would still do.
            const silentHandler = handlers.some((adapter) => typeof adapter.changeKind !== 'function');

            let claimed: ConfigChangeKind | undefined;
            for (const adapter of handlers) {
                if (typeof adapter.changeKind !== 'function') { continue; }

                const adapterKind = await adapter.changeKind(action, params);
                // Several adapters may claim one action — a config write and a data migration for
                // the same field. Any of them having work to do is work to do.
                if (adapterKind !== 'unchanged') {
                    claimed = adapterKind;
                    break;
                }
                claimed = 'unchanged';
            }

            const kind: ConfigChangeKind = claimed === undefined || (claimed === 'unchanged' && silentHandler)
                ? 'unknown'
                : claimed;

            kinds.push(kind);
        }

        return kinds;
    }


    /**
     * Whether any of these operations would change anything.
     *
     * `unknown` counts as yes: an adapter that cannot say must not have its operations dropped.
     */
    public async wouldOperationsChange(operations: IMigration['operations']): Promise<boolean> {
        const kinds = await this.classifyOperations(operations);
        return kinds.some((kind) => kind !== 'unchanged');
    }


    /**
     * Executes a single migration through all adapters.
     */
    /**
     * Run operations without wrapping them in a migration.
     *
     * For state a caller already holds in another form — an app delivers its bundle as config
     * files, and writing a migration for the operations derived from them would persist the same
     * information twice, in a file that then competes with the config tree for being the truth.
     * Nothing to track either: without a file on disk there is nothing a later boot could re-apply.
     */
    public async applyOperations(operations: IMigration['operations'], onOperation?: MigrationProgress, sourcePath?: string): Promise<void> {
        await this._runOperations(operations, sourcePath, onOperation);
    }


    private async _executeMigration(migration: IMigration, onOperation?: MigrationProgress): Promise<void> {
        consoleLog(`Executing migration: ${migration._mid} (${migration.label})`);
        await this._runOperations(migration.operations, migration._sourcePath, onOperation);
    }


    /**
     * One run of operations. Within it the feature lookup of a create reads the tree once
     * (helpers.withFeatureYmlsOfRun).
     */
    private async _runOperations(
        operations: IMigration['operations'],
        sourcePath: string | undefined,
        onOperation?: MigrationProgress,
    ): Promise<void> {
        await withFeatureYmlsOfRun(() => this._runEach(operations, sourcePath, onOperation));
    }


    private async _runEach(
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

            const typeOperation = ConfigTypeRegistry.getInstance().operationFor(action);
            try {
                const registered = typeOperation !== undefined;
                for (const adapter of this._adapters) {
                    if (!adapter.supports(action)) { continue; }

                    const handler = handlerOf(adapter, action, registered);
                    if (!handler) {
                        throw new Error(
                            `Adapter "${adapter.name}" claims to support "${action}" but has no implementation`,
                        );
                    }

                    try {
                        await handler(params);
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
            } finally {
                // ensureFeature and removeFeature change the feature ymls the run has read. Also
                // after a failure, as the yml may be half written.
                if (typeOperation?.descriptor.type === FEATURE_TYPE) {
                    forgetFeatureYmlsOfRun();
                }
            }

            onOperation?.({ ...progress, status: 'done' });
        }
    }
}

export default MigrationExecutor;
