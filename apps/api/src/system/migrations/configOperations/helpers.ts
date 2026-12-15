import * as Path from 'path';
import * as Fs from 'fs';
import { AsyncLocalStorage } from 'node:async_hooks';
import * as yaml from 'js-yaml';
import _ from 'lodash';
import { generateNewId } from '../../utils/idProvider/IdProvider.js';
import { consoleLog } from '../../utils/helper.js';
import { isConfigName, shown } from '../../configTypes/configNameRule.js';
import type { ConfigOperationContext, BundleConfig } from './types.js';
import { systemBundleOf } from '../../bundles/systemBundles.js';
import { CONFIG_TYPES, FEATURE_TYPE } from 'herp-types';
import type { ConfigChangeKind, IConfigTypeInfo, IMigrationOperationParams } from 'herp-types';

/**
 * @file Shared helpers of the config migration writers, the ones several types use: the bundle
 * lookup, the feature ymls of the tree (featureDocumentsInTree, which the delivery of an app reads
 * too), the folder a new document of a feature is filed under (read from the tree once per run of
 * operations, see withFeatureYmlsOfRun), the switch that lets an operation skip a missing target
 * (withMissingTargetsSkipped, for the migrations of a feature whose objects did not all arrive),
 * and the comparison of a stored
 * document with the params (storedChangeKind), which the change detection of the generic
 * operations, of the entity and of the bundle use. What only one type needs sits with that type
 * (entities/entityFiles, fields/fieldFiles). Only the change detection of the bundle
 * (configChangeKind) still lies here. The file stays free of ConfigTypeRegistry: the operations
 * the registry loads import it.
 */


export async function findBundleHid(ctx: ConfigOperationContext, bundleName: string): Promise<string> {
    const bundleFile = await ctx.fileAdapter.findFile<BundleConfig>(
        ctx.configurationsPath,
        { type: 'bundle', name: bundleName },
    );
    if (!bundleFile) {
        // A bundle the system provides in code has no yml on an instance.
        const system = systemBundleOf({ name: bundleName });
        if (system) { return system.hid; }
        throw new Error(`Bundle "${bundleName}" not found`);
    }
    return bundleFile.data._hid;
}


/** The folder of the feature row below a bundle folder: `features`. */
export function featuresFolder(): string {
    const row: IConfigTypeInfo | undefined = CONFIG_TYPES.find((candidate) => candidate.type === FEATURE_TYPE);
    if (!row || !('bundle' in row.folder)) {
        throw new Error('CONFIG_TYPES holds no feature row that is filed below a bundle');
    }
    return row.folder.bundle;
}

/** A feature yml as the tree holds it. */
export interface IFeatureDocumentInTree {
    /** Its `_hid`. */
    hid: string;
    /** The `bundle` it names, "" when it names none. */
    bundle: string;
    /** Whether it is marked deleted (`deleted: true`). */
    deleted: boolean;
    /** Where it lies, relative to the configurations folder, with "/" between the folders. */
    path: string;
    /** The document as the yml holds it. */
    data: Record<string, unknown>;
}

/**
 * Every feature yml in the tree (a document of type feature with a string `_hid`), live or marked
 * deleted, whether it builds or not, in the order the tree is read. It is one read of the tree,
 * the same one FileAdapter.findFile makes, of `.yml` files only. A tree that cannot be read holds
 * none. The delivery of an app reads it once per run to say which features are installed.
 */
export async function featureDocumentsInTree(ctx: ConfigOperationContext): Promise<Array<IFeatureDocumentInTree>> {
    const files = await ctx.fileAdapter.readFilesInDirectory<unknown>(ctx.configurationsPath, ['yml'], true).catch(() => undefined);
    if (!files) {
        return [];
    }
    const found: Array<IFeatureDocumentInTree> = [];
    for (const file of files) {
        const data = file.data;
        if (typeof data !== 'object' || data === null) {
            continue;
        }
        const document = data as Record<string, unknown>;
        if (document.type !== FEATURE_TYPE || typeof document._hid !== 'string') {
            continue;
        }
        found.push({
            hid: document._hid,
            bundle: typeof document.bundle === 'string' ? document.bundle : '',
            deleted: document.deleted === true,
            path: Path.relative(ctx.configurationsPath, file.fullPath).split(Path.sep).join('/'),
            data: document,
        });
    }
    return found;
}

/**
 * The feature ymls one run of operations has read, per configurations folder: the last read of
 * the tree that found the feature it was asked for. It travels with the run (AsyncLocalStorage),
 * so the writers need no handle on it. Code outside a run finds none.
 */
const featureYmlsOfRun = new AsyncLocalStorage<Map<string, Array<IFeatureDocumentInTree>>>();

/**
 * Runs `task` as one run of operations: within it, the feature lookup of a create
 * (featureFolderOf) reads the tree once and answers later lookups of a feature it found from that
 * read. A lookup of a feature that read did not find reads the tree again. MigrationExecutor
 * opens one per run of operations.
 */
export function withFeatureYmlsOfRun<T>(task: () => Promise<T>): Promise<T> {
    return featureYmlsOfRun.run(new Map(), task);
}

/**
 * Forgets what the current run has read of the feature ymls. MigrationExecutor calls it after an
 * `ensureFeature` or `removeFeature`, which change them. Outside a run it does nothing.
 */
export function forgetFeatureYmlsOfRun(): void {
    featureYmlsOfRun.getStore()?.clear();
}

/**
 * Whether the operations of the current task may find their target missing. It travels with the
 * task (AsyncLocalStorage). Code outside such a task finds it unset.
 */
const missingTargetsSkipped = new AsyncLocalStorage<boolean>();

/**
 * Runs `task` so that an operation whose target is missing is skipped with a log line instead of
 * failing (skipsMissingTarget). applyAppMigrations opens it for a migration of a feature whose
 * objects did not all arrive on the instance: the delivery brings them in their new shape.
 */
export function withMissingTargetsSkipped<T>(task: () => Promise<T>): Promise<T> {
    return missingTargetsSkipped.run(true, task);
}

/**
 * The check of an operation that found its target missing. Inside withMissingTargetsSkipped it
 * logs `problem` and answers true: the operation returns without a change. Outside it answers
 * false, and the operation throws `problem`.
 */
export function skipsMissingTarget(problem: string): boolean {
    if (missingTargetsSkipped.getStore() !== true) {
        return false;
    }
    consoleLog(`${problem}, skipping: the feature's object is not on this instance yet, and its delivery brings it in its new shape`);
    return true;
}

/** Every feature yml in the tree that holds the hid, in the order the tree is read. */
async function featureDocumentsOf(ctx: ConfigOperationContext, feature: string): Promise<Array<Record<string, unknown>>> {
    const run = featureYmlsOfRun.getStore();
    const read = run?.get(ctx.configurationsPath);
    const remembered = read?.filter((found) => found.hid === feature) ?? [];
    if (remembered.length) {
        return remembered.map((found) => found.data);
    }
    const scanned = await featureDocumentsInTree(ctx);
    const found = scanned.filter((candidate) => candidate.hid === feature);
    // Only a read that found the feature is kept.
    if (run && found.length) {
        run.set(ctx.configurationsPath, scanned);
    }
    return found.map((candidate) => candidate.data);
}

/**
 * The folder a new document of a feature is filed under, below the folder of its bundle and
 * before its type folder: `features/<name of the feature>`. It is "" for a document of the core
 * (no feature: undefined, null or ""). The yml of the feature is looked up in the tree by its hid
 * and the bundle of the document, wherever it lies, and the folder comes from its name. Asked on a
 * create only: an update never moves a file.
 *
 * A yml of the own bundle is taken first, so a copy of it in another bundle does not get in the
 * way. Among the ymls of the own bundle, one that is not marked deleted is taken first. One that
 * is only there marked deleted still answers: whether a feature is installed is not asked here.
 * A yml of another bundle is only looked at when the own bundle has none. It never gives a
 * folder, it only says in the refusal which bundle the feature belongs to.
 *
 * Throws, so that the create is refused before anything is written, when no feature yml with the
 * hid lies in the tree, when its name cannot be a folder (no name, or no config name), or when the
 * feature belongs to another bundle than `bundleHid`. A name like `migrations` is a folder like
 * any other below `features`: MigrationLoader reads only the `*.migration.yml` files that lie
 * directly in such a folder. The lookup never writes, and it never creates a feature yml.
 *
 * Within a run of operations (withFeatureYmlsOfRun) a lookup of a feature an earlier read of the
 * run found is answered from that read. The answer is the same, as long as only `ensureFeature`
 * and `removeFeature` change feature ymls during the run: they make the run forget it.
 */
export async function featureFolderOf(ctx: ConfigOperationContext, feature: string | null | undefined, bundleHid: string): Promise<string> {
    if (feature === undefined || feature === null || feature === '') {
        return '';
    }
    const found = await featureDocumentsOf(ctx, feature);
    const own = found.filter((candidate) => candidate.bundle === bundleHid);
    const data = own.find((candidate) => candidate.deleted !== true) ?? own[0] ?? found[0];
    if (!data) {
        throw new Error(`Feature ${shown(feature)} not found: the yml of a feature must lie in the configuration tree before a document of it is created`);
    }
    const { name, bundle } = data;
    if (name === undefined || name === null) {
        throw new Error(`Feature ${shown(feature)} has no name, so it has no folder`);
    }
    if (!isConfigName(name)) {
        throw new Error(`Feature ${shown(feature)} has the name ${shown(name)}, which cannot be a folder: it may hold letters, digits, "_" and "-" only`);
    }
    const folder = String(name);
    if (bundle !== bundleHid) {
        throw new Error(`Feature ${shown(feature)} (${folder}) belongs to bundle ${shown(bundle)}, not to ${shown(bundleHid)}: a feature holds documents of its own bundle only`);
    }
    return Path.join(featuresFolder(), folder);
}


export async function ensureBundleExists(ctx: ConfigOperationContext, bundleName: string, bundleHid?: string): Promise<string> {
    const bundleFile = await ctx.fileAdapter.findFile<BundleConfig>(
        ctx.configurationsPath,
        { type: 'bundle', name: bundleName },
    );

    if (bundleFile) { return bundleFile.data._hid; }

    const hid = bundleHid || generateNewId('Bundle').toString();
    const bundleData: BundleConfig = {
        _hid: hid,
        type: 'bundle',
        name: bundleName,
        label: bundleName,
    };

    const bundleDirPath = Path.join(ctx.configurationsPath, bundleName);
    await Fs.promises.mkdir(bundleDirPath, { recursive: true });

    const filePath = Path.join(bundleDirPath, `${bundleName}.bundle.yml`);
    await Fs.promises.writeFile(filePath, yaml.dump(bundleData));
    consoleLog(`Created bundle "${bundleName}"`);

    return hid;
}


/**
 * The change detection of `ensureBundle`, its only caller: finds the bundle document by its name
 * and compares it ({@link storedChangeKind}). The generic operations and the entity writer hold
 * their document already and call storedChangeKind themselves.
 *
 * Answers what the operation would *do* rather than merely whether it would do something. The
 * distinction is the whole point of a review: an operator looking at an update wants to see the two
 * or three objects that actually change, and telling "creates" from "rewrites" from "nothing" is
 * what turns a list of everything a package contains into that.
 *
 * The fields listed are the ones the matching `ensureX` writes — they have to stay in step, or this
 * reports "unchanged" for a difference that is then written anyway.
 */
export async function configChangeKind(
    ctx: ConfigOperationContext,
    type: string,
    params: IMigrationOperationParams,
    fields: string[],
): Promise<ConfigChangeKind> {
    let bundleHid: string;
    try {
        bundleHid = type === 'bundle'
            ? ''
            : (params.bundleHid as string) ?? await findBundleHid(ctx, params.bundle);
    } catch {
        return 'create'; // Bundle not found → nothing of this exists yet
    }

    const identifiers = type === 'bundle'
        ? { type, name: params.name }
        : { type, name: params.name, bundle: bundleHid };

    const existing = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        identifiers,
    );

    if (!existing) { return 'create'; }

    return storedChangeKind(existing.data as Record<string, unknown>, params, fields);
}

/**
 * Whether the params would change a stored document, over the given keys: the comparison of
 * {@link configChangeKind} for a caller that already holds the document, so it is not searched a
 * second time.
 */
export function storedChangeKind(data: Readonly<Record<string, unknown>>, params: IMigrationOperationParams, fields: ReadonlyArray<string>): 'update' | 'unchanged' {
    for (const field of fields) {
        if (params[field] !== undefined && !_.isEqual(data[field], params[field])) {
            // A cleared value and an absent key mean the same thing: the writers delete the yml
            // key when a value is cleared, so this pairing reported as "update" would produce a
            // fresh no-op migration on every single save, forever.
            if (data[field] === undefined && isClearedValue(params[field])) {
                continue;
            }
            return 'update';
        }
    }

    return 'unchanged';
}

/** Empty in every shape a designer payload clears to — the values whose yml key a writer deletes. */
function isClearedValue(value: unknown): boolean {
    return value === null
        || value === ''
        || (Array.isArray(value) && value.length === 0)
        || (_.isPlainObject(value) && Object.keys(value as object).length === 0);
}
