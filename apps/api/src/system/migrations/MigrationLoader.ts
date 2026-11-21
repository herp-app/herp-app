import * as Path from 'path';
import * as Fs from 'fs';
import type { IMigration } from 'herp-types';
import FileAdapter from '../../adapters/FileAdapter.js';
import { consoleWarn } from '../utils/helper.js';

/**
 * @file Loads the `*.migration.yml` files of the configuration tree, validates their shape and
 * orders them by bundle, sequence and their `requires`.
 */

/**
 * Scans configuration directories for *.migration.yml files,
 * parses them, validates basic structure, and returns a sorted list.
 * Uses FileAdapter for consistent YAML parsing.
 */
class MigrationLoader {

    private _fileAdapter: FileAdapter = FileAdapter.getInstance();

    /**
     * Loads all migration files from the given configurations directory.
     * Scans recursively for any directory named "migrations" or "_migrations"
     * and reads all *.migration.yml files within.
     *
     * @param configurationsPath Absolute path to the configurations directory
     * @returns Sorted array of parsed migrations
     */
    public async loadMigrations(configurationsPath: string): Promise<IMigration[]> {
        const migrationDirs = await this._findMigrationDirectories(configurationsPath);
        const migrations: IMigration[] = [];

        for (const dir of migrationDirs) {
            const files = await this._readMigrationFiles(dir);
            migrations.push(...files);
        }

        return this._sortMigrations(migrations);
    }


    /**
     * Recursively finds all directories named "migrations" or "_migrations"
     * under the given root path.
     */
    private async _findMigrationDirectories(rootPath: string): Promise<string[]> {
        const result: string[] = [];
        const normalizedRoot = Path.normalize(rootPath);

        try {
            await Fs.promises.access(normalizedRoot, Fs.constants.F_OK);
        } catch {
            return result;
        }

        await this._scanForMigrationDirs(normalizedRoot, result);
        return result;
    }


    private async _scanForMigrationDirs(dirPath: string, result: string[]): Promise<void> {
        let entries: Fs.Dirent[];
        try {
            entries = await Fs.promises.readdir(dirPath, { withFileTypes: true });
        } catch {
            return;
        }

        for (const entry of entries) {
            if (!entry.isDirectory()) { continue; }

            const fullPath = Path.join(dirPath, entry.name);

            if (entry.name === 'migrations' || entry.name === '_migrations') {
                result.push(fullPath);
            } else {
                await this._scanForMigrationDirs(fullPath, result);
            }
        }
    }


    /**
     * Reads and parses all *.migration.yml files in a directory using FileAdapter.
     */
    private async _readMigrationFiles(dirPath: string): Promise<IMigration[]> {
        const migrations: IMigration[] = [];

        try {
            const fileDataList = await this._fileAdapter.readFilesInDirectory<IMigration>(
                dirPath,
                ['yml'],
                false,
                /\.migration$/,  // FileAdapter strips the extension, so we match against the name without .yml
            );

            for (const fileData of fileDataList) {
                if (this._isValidMigration(fileData.data, fileData.fullPath)) {
                    fileData.data._sourcePath = fileData.fullPath;
                    migrations.push(fileData.data);
                }
            }
        } catch (error) {
            consoleWarn(`Failed to read migration directory ${dirPath}: ${error}`);
        }

        return migrations;
    }


    /**
     * Validates that a parsed YAML object has the required migration fields.
     */
    private _isValidMigration(data: unknown, filePath: string): data is IMigration {
        if (!data || typeof data !== 'object') {
            consoleWarn(`Invalid migration file (not an object): ${filePath}`);
            return false;
        }

        const migration = data as Record<string, unknown>;
        const requiredFields: Array<{ key: string; type: string }> = [
            { key: '_mid', type: 'string' },
            { key: 'source', type: 'string' },
            { key: 'sequence', type: 'number' },
            { key: 'bundle', type: 'string' },
            { key: 'label', type: 'string' },
        ];

        for (const field of requiredFields) {
            if (!(field.key in migration)) {
                consoleWarn(`Migration file missing required field "${field.key}": ${filePath}`);
                return false;
            }
            if (typeof migration[field.key] !== field.type) {
                consoleWarn(`Migration field "${field.key}" has wrong type (expected ${field.type}): ${filePath}`);
                return false;
            }
        }

        if (migration.onDemand !== undefined && typeof migration.onDemand !== 'boolean') {
            consoleWarn(`Migration field "onDemand" must be true or false: ${filePath}`);
            return false;
        }

        if (!Array.isArray(migration.operations)) {
            consoleWarn(`Migration field "operations" must be an array: ${filePath}`);
            return false;
        }

        if (migration.operations.length === 0) {
            consoleWarn(`Migration has no operations: ${filePath}`);
            return false;
        }

        for (const op of migration.operations as Array<Record<string, unknown>>) {
            if (!op.action || typeof op.action !== 'string') {
                consoleWarn(`Migration operation missing "action": ${filePath}`);
                return false;
            }
            if (!op.params || typeof op.params !== 'object') {
                consoleWarn(`Migration operation missing "params": ${filePath}`);
                return false;
            }
        }

        return true;
    }


    /**
     * Sorts migrations by dependencies (requires), then by bundle, then by sequence.
     * Uses topological sort to respect cross-bundle dependencies.
     */
    private _sortMigrations(migrations: IMigration[]): IMigration[] {
        // First pass: simple sort by bundle + sequence
        const sorted = [...migrations].sort((a, b) => {
            if (a.bundle !== b.bundle) { return a.bundle.localeCompare(b.bundle); }
            return a.sequence - b.sequence;
        });

        // Second pass: topological sort respecting requires
        return this._topologicalSort(sorted);
    }


    /**
     * Topological sort that respects requires dependencies.
     * If migration A requires bundle B sequence >= N, then all migrations
     * from bundle B with sequence <= N must come before A.
     */
    private _topologicalSort(migrations: IMigration[]): IMigration[] {
        const result: IMigration[] = [];
        const remaining = new Set(migrations.map((m) => m._mid));
        const migrationMap = new Map(migrations.map((m) => [m._mid, m]));

        // Build a set of loaded sequences per bundle so we can handle gaps
        // (e.g. earlier migrations were cleaned up after a version bump).
        const loadedSequences = new Map<string, Set<number>>();
        for (const m of migrations) {
            if (!loadedSequences.has(m.bundle)) {
                loadedSequences.set(m.bundle, new Set());
            }
            loadedSequences.get(m.bundle)!.add(m.sequence);
        }

        // Track what's been "resolved" - bundle → highest resolved sequence
        const resolved: Record<string, number> = {};

        let maxIterations = migrations.length * migrations.length;
        while (remaining.size > 0 && maxIterations-- > 0) {
            let added = false;

            for (const mid of remaining) {
                const migration = migrationMap.get(mid)!;
                if (this._dependenciesMet(migration, resolved, loadedSequences)) {
                    result.push(migration);
                    remaining.delete(mid);

                    // Update resolved state
                    const currentMax = resolved[migration.bundle] ?? 0;
                    if (migration.sequence > currentMax) {
                        resolved[migration.bundle] = migration.sequence;
                    }

                    added = true;
                    break; // restart loop to recheck dependencies
                }
            }

            if (!added) {
                const unresolved = [...remaining].join(', ');
                throw new Error(
                    `Circular or unresolvable migration dependencies detected. ` +
                    `Unresolved migrations: ${unresolved}`,
                );
            }
        }

        return result;
    }


    /**
     * Checks if all dependencies of a migration are met.
     */
    private _dependenciesMet(
        migration: IMigration,
        resolved: Record<string, number>,
        loadedSequences: Map<string, Set<number>>,
    ): boolean {
        // Must respect sequence within the same bundle.
        // Only require the previous sequence if it actually exists on disk.
        // This handles gaps where earlier migrations were cleaned up (e.g. version bumps).
        if (migration.sequence > 1) {
            const bundleSeqs = loadedSequences.get(migration.bundle);
            if (bundleSeqs?.has(migration.sequence - 1)) {
                const bundleMax = resolved[migration.bundle] ?? 0;
                if (bundleMax < migration.sequence - 1) {
                    return false;
                }
            }
        }

        // Check explicit requires
        if (migration.requires) {
            for (const [bundle, minSequence] of Object.entries(migration.requires)) {
                const resolvedSequence = resolved[bundle] ?? 0;
                if (resolvedSequence < minSequence) {
                    return false;
                }
            }
        }

        return true;
    }
}

export default MigrationLoader;
