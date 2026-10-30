import * as Fs from 'fs';
import * as Path from 'path';
import * as os from 'os';
import _ from 'lodash';
import { jest } from '@jest/globals';
import type { IMigrationOperationParams } from 'herp-types';
import FileAdapter from '../../src/adapters/FileAdapter.js';
import nconf from 'nconf';
import { getServerConfigs } from '../../src/serverconfig/index.js';
import type { ConfigOperationContext } from '../../src/system/migrations/configOperations/types.js';
import { changeKindOf, ensureConfig, removeConfig } from '../../src/system/configTypes/configTypeOperations.js';
import type { ILegacyPair } from './legacyDescriptors.js';

/**
 * @file Harness of the config type differential tests (D5): runs the same operations on two copies
 * of one configuration tree — once through a type's legacy functions, once through the generic
 * operations with its descriptor — and renders each side byte-exactly (every operation's result or
 * error, every log line, every file of the tree), so the two renderings must be equal string for
 * string. Hids a writer generated differ per run and are masked; every hid of the input is kept.
 */

export type Side = 'legacy' | 'generic';

/** Files of a tree by path relative to its root. */
export type TreeFiles = Record<string, string>;

export type StepKind = 'ensure' | 'remove' | 'changeKind';

export interface IStep {
    kind: StepKind;
    params: IMigrationOperationParams;
}

/** The js-yaml dump folds a path at its spaces: a temp folder with one falls back to /tmp. */
export function tempBase(): string {
    const base = os.tmpdir();
    return /\s/.test(base) ? '/tmp' : base;
}

const HID = /\b([A-Za-z][A-Za-z0-9]*(?:__[A-Za-z0-9_]+)?)\.([0-9a-f]{24})\b/g;

/** The hex parts of every hid in the texts — the hids an output may carry unmasked. */
export function hexesOf(...texts: Array<string>): Set<string> {
    const hexes = new Set<string>();
    for (const text of texts) {
        for (const match of text.matchAll(HID)) {
            hexes.add(match[2]);
        }
    }
    return hexes;
}

/** The tree root as `<tree>`, every hid whose hex is not `known` as `<Prefix>.<generated>`. */
export function maskText(text: string, root: string, known: ReadonlySet<string>): string {
    return text.split(root).join('<tree>').replace(HID, (match, prefix: string, hex: string) => (
        known.has(hex) ? match : `${prefix}.<generated>`
    ));
}

/** Every file below `root`, sorted by path. */
export async function readTree(root: string): Promise<Map<string, string>> {
    const files: Array<[string, string]> = [];
    const walk = async (directory: string): Promise<void> => {
        for (const entry of await Fs.promises.readdir(directory, { withFileTypes: true })) {
            const fullPath = Path.join(directory, entry.name);
            if (entry.isDirectory()) {
                await walk(fullPath);
            } else {
                files.push([Path.relative(root, fullPath).split(Path.sep).join('/'), await Fs.promises.readFile(fullPath, 'utf-8')]);
            }
        }
    };
    await walk(root);
    files.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return new Map(files);
}

export async function writeTree(root: string, files: TreeFiles): Promise<void> {
    for (const [relativePath, content] of Object.entries(files)) {
        const fullPath = Path.join(root, relativePath);
        await Fs.promises.mkdir(Path.dirname(fullPath), { recursive: true });
        await Fs.promises.writeFile(fullPath, content);
    }
}

/** Render a tree: one fenced block per file. */
export function renderTree(files: Map<string, string>, mask: (text: string) => string): Array<string> {
    const lines: Array<string> = [];
    for (const [path, content] of files) {
        lines.push(`== ${path}`, mask(content), '==');
    }
    return lines;
}

/** One operation of a type, through the side's code path. */
export async function runStep(ctx: ConfigOperationContext, pair: ILegacyPair, side: Side, step: IStep): Promise<string> {
    const params = _.cloneDeep(step.params);
    try {
        if (step.kind === 'changeKind') {
            return `kind ${side === 'legacy' ? await pair.legacy.changeKind(ctx, params) : await changeKindOf(ctx, pair.descriptor, params)}`;
        }
        if (step.kind === 'ensure') {
            await (side === 'legacy' ? pair.legacy.ensure(ctx, params) : ensureConfig(ctx, pair.descriptor, params));
        } else {
            await (side === 'legacy' ? pair.legacy.remove(ctx, params) : removeConfig(ctx, pair.descriptor, params));
        }
        return `${step.kind} ok`;
    } catch (error) {
        return `${step.kind} error: ${error instanceof Error ? error.message : String(error)}`;
    }
}

/**
 * Collect what `consoleLog` prints while `run` runs. Test runs keep console logging off; it is
 * switched on for the duration so the writers' log lines take part in the comparison.
 */
export async function withLogs<T>(run: () => Promise<T>): Promise<{ result: T; logs: Array<string> }> {
    const previous = getServerConfigs().consoleLogging;
    const logs: Array<string> = [];
    const spy = jest.spyOn(console, 'log').mockImplementation((...args: Array<unknown>) => {
        logs.push(args.map(String).join(' '));
    });
    nconf.set('server:consoleLogging', true);
    try {
        return { result: await run(), logs };
    } finally {
        nconf.set('server:consoleLogging', previous);
        spy.mockRestore();
    }
}


/** Two configuration trees in the OS temp folder, reset to the same seed for every case. */
export class TwinTrees {

    private constructor(private readonly _roots: Record<Side, string>) {}

    public static async create(): Promise<TwinTrees> {
        const base = await Fs.promises.mkdtemp(Path.join(tempBase(), 'herp-config-twins-'));
        return new TwinTrees({ legacy: Path.join(base, 'legacy'), generic: Path.join(base, 'generic') });
    }

    public root(side: Side): string {
        return this._roots[side];
    }

    /**
     * Seed both trees with `seed`, run the steps on each through its side's code path and render
     * both: results, log lines and the files the trees hold afterwards.
     */
    public async run(pair: ILegacyPair, seed: TreeFiles, steps: Array<IStep>): Promise<Record<Side, string>> {
        const known = hexesOf(...Object.values(seed), JSON.stringify(steps));
        const rendered = {} as Record<Side, string>;
        for (const side of ['legacy', 'generic'] as const) {
            const root = this._roots[side];
            await Fs.promises.rm(root, { recursive: true, force: true });
            await Fs.promises.mkdir(root, { recursive: true });
            await writeTree(root, seed);
            const ctx: ConfigOperationContext = { configurationsPath: root, fileAdapter: FileAdapter.getInstance() };
            const { result: outcomes, logs } = await withLogs(async () => {
                const results: Array<string> = [];
                for (const step of steps) {
                    results.push(await runStep(ctx, pair, side, step));
                }
                return results;
            });
            const mask = (text: string): string => maskText(text, root, known);
            rendered[side] = [
                ...outcomes.map(mask),
                ...logs.map((line) => `log ${mask(line)}`),
                ...renderTree(await readTree(root), mask),
            ].join('\n');
        }
        return rendered;
    }

    public async dispose(): Promise<void> {
        await Fs.promises.rm(Path.dirname(this._roots.legacy), { recursive: true, force: true });
    }
}
