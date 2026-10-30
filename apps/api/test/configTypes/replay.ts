import * as Fs from 'fs';
import * as Path from 'path';
import type { IMigrationOperation } from 'herp-types';
import FileAdapter from '../../src/adapters/FileAdapter.js';
import type { ConfigOperationContext } from '../../src/system/migrations/configOperations/types.js';
import { captureBundle } from '../../src/system/migrations/captureBundle.js';
import { LEGACY_PAIRS, counterReferencePair, type ILegacyPair } from './legacyDescriptors.js';
import { hexesOf, maskText, readTree, renderTree, runStep, tempBase, withLogs, type Side } from './twinTrees.js';

/**
 * @file Replay harness of the config type differential (D5, design 3 "replay test", critique C8):
 * captures every bundle of a real configuration tree — or groups an app's delivered configuration
 * per bundle the way an installation does — and applies the operations of the legacy-paired types
 * once through the legacy writers and once through the generic operations, onto an empty tree and
 * onto a copy of a target tree, with the change kind before and after every operation. Counters
 * (BQ3) are captured since Q3 and replayed through their reference writer (counterReferencePair)
 * against the generic operations. Source trees are only read: they are copied into the OS temp
 * folder first.
 */

type ConfigObject = Record<string, unknown>;

/**
 * Types a capture cannot take today and that no replayed writer handles: lists fail the capture
 * (G5), `untranslated` is a runtime store. Counters are captured since BQ3 (G6 closed); appInstance
 * docs, which failed the capture at HEAD (G18), are skipped by the capture itself since B8a, like
 * the app records beside them.
 */
const SKIPPED_TYPES = new Set(['list', 'untranslated']);

/** The paired types by their `ensure<Type>` / `remove<Type>` actions: the legacy pairs and the counter's reference. */
const PAIR_BY_ACTION = new Map<string, ILegacyPair>([...LEGACY_PAIRS, counterReferencePair].flatMap((pair) => {
    const name = pair.descriptor.type.charAt(0).toUpperCase() + pair.descriptor.type.slice(1);
    return [[`ensure${name}`, pair], [`remove${name}`, pair]];
}));

/** A read-only source copied into a fresh temp folder (its .git left out). */
export async function copySource(source: string): Promise<string> {
    const target = await Fs.promises.mkdtemp(Path.join(tempBase(), 'herp-config-replay-'));
    await Fs.promises.cp(source, target, { recursive: true, filter: (path) => Path.basename(path) !== '.git' });
    return target;
}

/**
 * The configuration documents of a tree. `installed`: as ConfigurationDAO loads them (soft-deleted
 * ones left out); otherwise as an app delivers them (every typed document).
 */
export async function readDocuments(root: string, installed: boolean): Promise<Array<ConfigObject>> {
    const files = await FileAdapter.getInstance().readFilesInDirectory<ConfigObject>(root, ['yml', 'yaml'], true);
    return files
        .map((file) => file.data)
        .filter((data) => data && typeof data === 'object' && data.type !== undefined && !(installed && data.deleted === true))
        .filter((data) => !SKIPPED_TYPES.has(String(data.type)));
}

/** Every bundle of an installed tree, captured as `capture-bundle` does. */
export function captureTree(documents: Array<ConfigObject>): Array<IMigrationOperation> {
    const operations: Array<IMigrationOperation> = [];
    for (const bundle of documents.filter((document) => document.type === 'bundle')) {
        const bundleHid = String(bundle._hid);
        const own = documents.filter((document) => document !== bundle && String(document.bundle) === bundleHid);
        operations.push(...captureBundle([bundle, ...own], String(bundle.name), bundleHid));
    }
    return operations;
}

/**
 * An app's delivery grouped per bundle as appConfigurationGroups does: a shipped bundle names
 * itself, any other bundle is looked up among the target's bundles; a group of neither is dropped.
 */
export function captureDelivery(documents: Array<ConfigObject>, knownBundles: Array<ConfigObject>): Array<IMigrationOperation> {
    const groups = new Map<string, Array<ConfigObject>>();
    for (const document of documents) {
        const bundleHid = document.type === 'bundle' ? String(document._hid ?? '') : String(document.bundle ?? '');
        if (bundleHid) {
            groups.set(bundleHid, [...(groups.get(bundleHid) ?? []), document]);
        }
    }
    const operations: Array<IMigrationOperation> = [];
    for (const [bundleHid, group] of groups) {
        const shipped = group.find((document) => document.type === 'bundle');
        const known = knownBundles.find((bundle) => String(bundle._hid) === bundleHid);
        const bundleName = String(shipped?.name ?? known?.name ?? '');
        if (bundleName) {
            operations.push(...captureBundle(group, bundleName, bundleHid));
        }
    }
    return operations;
}

/** The operations a legacy-paired type writes. */
export function pairedOperations(operations: Array<IMigrationOperation>): Array<IMigrationOperation> {
    return operations.filter((operation) => PAIR_BY_ACTION.has(operation.action));
}

export interface IReplayResult {
    operations: number;
    files: number;
    /** The first line where the two renderings differ, with its neighbourhood; undefined when equal. */
    difference?: string;
}

/**
 * Apply `operations` on two copies of `base` (an empty tree when undefined) — legacy writers on one,
 * generic operations on the other — and compare everything: per operation the change kind before,
 * the result and the change kind after, the log lines, and every file of both trees. `override`
 * replaces the pair of its type (a harness self-test with a wrong descriptor).
 */
export async function replay(operations: Array<IMigrationOperation>, base: string | undefined, knownTexts: Array<string>, override?: ILegacyPair): Promise<IReplayResult> {
    const work = await Fs.promises.mkdtemp(Path.join(tempBase(), 'herp-config-replay-run-'));
    try {
        const known = hexesOf(...knownTexts, JSON.stringify(operations));
        const rendered = {} as Record<Side, Array<string>>;
        let files = 0;
        for (const side of ['legacy', 'generic'] as const) {
            const root = Path.join(work, side);
            if (base) {
                await Fs.promises.cp(base, root, { recursive: true });
            } else {
                await Fs.promises.mkdir(root, { recursive: true });
            }
            const ctx: ConfigOperationContext = { configurationsPath: root, fileAdapter: FileAdapter.getInstance() };
            const { result: outcomes, logs } = await withLogs(async () => {
                const lines: Array<string> = [];
                for (const operation of operations) {
                    const paired = PAIR_BY_ACTION.get(operation.action) as ILegacyPair;
                    const pair = override?.descriptor.type === paired.descriptor.type ? override : paired;
                    const kind = operation.action.startsWith('ensure') ? 'ensure' : 'remove';
                    const before = await runStep(ctx, pair, side, { kind: 'changeKind', params: operation.params });
                    const result = await runStep(ctx, pair, side, { kind, params: operation.params });
                    const after = await runStep(ctx, pair, side, { kind: 'changeKind', params: operation.params });
                    lines.push(`${operation.action} ${String(operation.params.name)}: ${before} · ${result} · ${after}`);
                }
                return lines;
            });
            const mask = (text: string): string => maskText(text, root, known);
            const tree = await readTree(root);
            files = tree.size;
            rendered[side] = [...outcomes.map(mask), ...logs.map((line) => `log ${mask(line)}`), ...renderTree(tree, mask)];
        }
        const length = Math.max(rendered.legacy.length, rendered.generic.length);
        for (let index = 0; index < length; index++) {
            if (rendered.legacy[index] !== rendered.generic[index]) {
                const around = (lines: Array<string>): string => lines.slice(Math.max(0, index - 3), index + 4).join('\n');
                return { operations: operations.length, files, difference: `line ${index}\n--- legacy\n${around(rendered.legacy)}\n--- generic\n${around(rendered.generic)}` };
            }
        }
        return { operations: operations.length, files };
    } finally {
        await Fs.promises.rm(work, { recursive: true, force: true });
    }
}

/** Every file's text below `root` — the hids a replay may show unmasked. */
export async function textsOf(root: string): Promise<Array<string>> {
    return [...(await readTree(root)).values()];
}
