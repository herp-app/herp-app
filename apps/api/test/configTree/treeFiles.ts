import * as Fs from 'fs';
import * as Path from 'path';
import * as os from 'os';
import FileAdapter from '../../src/adapters/FileAdapter.js';

/**
 * @file Helpers of the specs that run config operations on a configuration tree in the OS temp
 * folder. They pick the folder, write the files, read every file back and render it byte-exactly.
 * They also read the configuration documents as ConfigurationDAO loads them or as an app delivers
 * them.
 */

/** Files of a tree by path relative to its root. */
export type TreeFiles = Record<string, string>;

type ConfigObject = Record<string, unknown>;

/** Types no config writer handles, left out of the documents: a list and the `untranslated` runtime store. */
const SKIPPED_TYPES = new Set(['list', 'untranslated']);

/**
 * The folder trees are created in. Older field writers put the executor's `_sourcePath` into a
 * yml, and js-yaml folds a path at its spaces. A temp folder with a space would split the path over
 * two lines and fail a golden for that reason alone. Such a TMPDIR falls back to /tmp.
 */
export function tempBase(): string {
    const base = os.tmpdir();
    return /\s/.test(base) ? '/tmp' : base;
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
