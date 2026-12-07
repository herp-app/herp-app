import * as yaml from 'js-yaml';
import { bundleToEnsureOperations, unknownFeatureProblems } from '../system/migrations/bundleToEnsureOperations.js';

/**
 * @file What the export-bundle-migration command writes, built before any write and without any
 * I/O, so a spec can ask it (cli/exportBundleMigration.ts boots the system and has none). It takes
 * the documents of the named bundle out of all loaded ones and builds the migration file as yml.
 * Or it gives the lines that say why nothing is written, and no file: the bundle is not there, or
 * a document of the bundle names a feature the export does not hold (`unknownFeatureProblems`).
 */

/** A raw parsed config object. Kept structural so both herp-types' and the api's `IValues` fit. */
type ConfigObject = Record<string, unknown>;

/** The migration file of a bundle, ready to write. */
export interface IBundleMigrationFile {
    /** The migration as yml text. */
    output: string;
    /** How many operations the migration holds. */
    operationCount: number;
}

/** Why no migration file is built. There is nothing the command could write. */
export interface IBundleMigrationRefusal {
    /** The lines the command prints, in their order. */
    problems: Array<string>;
}

/**
 * Build the migration file of a bundle, or say why it is not built.
 *
 * @param all        every loaded configuration, of all bundles
 * @param bundleName the name of the bundle to export
 * @param label      the label of the migration; without one it is `Capture of <bundle>`
 */
export function bundleMigrationOutput(all: Array<ConfigObject>, bundleName: string, label?: string): IBundleMigrationFile | IBundleMigrationRefusal {
    const bundleConfig = all.find((config) => config.type === 'bundle' && config.name === bundleName);
    if (!bundleConfig) {
        return { problems: [`Bundle "${bundleName}" not found in the configurations folder`] };
    }
    const bundleHid = String(bundleConfig._hid);
    const configObjects = [bundleConfig, ...all.filter((config) => String(config.bundle) === bundleHid)];

    // A document that names a feature the export does not hold would stop the replay halfway.
    const featureProblems = unknownFeatureProblems(configObjects);
    if (featureProblems.length) {
        return {
            problems: [
                `Bundle "${bundleName}" is not exported: ${featureProblems.length} document(s) name a feature the export does not hold. Nothing was written.`,
                ...featureProblems,
            ],
        };
    }

    const operations = bundleToEnsureOperations(configObjects, bundleName, bundleHid);
    const output = yaml.dump({
        bundle: bundleName,
        label: label ?? `Capture of ${bundleName}`,
        operations,
    });
    return { output, operationCount: operations.length };
}
