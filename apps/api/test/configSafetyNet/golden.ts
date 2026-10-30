import * as Fs from 'fs';
import * as Path from 'path';
import { fileURLToPath } from 'node:url';
import { expect } from '@jest/globals';

/**
 * @file Golden files of the configuration safety net: a spec renders what the code does today as
 * text and compares it byte for byte with `goldens/<name>` next to the spec. A missing golden fails;
 * `HERP_UPDATE_GOLDENS=1` (re)writes them — only ever followed by reading the diff, because a
 * golden that was regenerated without review proves nothing. A second code path that must render
 * the same golden compares with it and never writes it.
 */

const UPDATE = process.env.HERP_UPDATE_GOLDENS === '1';

/** The path of a golden of the spec at `specUrl` (`import.meta.url`). */
export function goldenPath(specUrl: string, name: string): string {
    return Path.join(Path.dirname(fileURLToPath(specUrl)), 'goldens', name);
}

function contentOf(actual: string): string {
    return actual.endsWith('\n') ? actual : `${actual}\n`;
}

function readGolden(path: string): string {
    if (!Fs.existsSync(path)) {
        throw new Error(`Golden ${path} is missing — run the spec once with HERP_UPDATE_GOLDENS=1 and review what it wrote.`);
    }
    return Fs.readFileSync(path, 'utf-8');
}

/** Compares `actual` with the golden, or writes it when `HERP_UPDATE_GOLDENS=1`. */
export function expectGolden(specUrl: string, name: string, actual: string): void {
    const path = goldenPath(specUrl, name);
    const content = contentOf(actual);
    if (UPDATE) {
        Fs.mkdirSync(Path.dirname(path), { recursive: true });
        Fs.writeFileSync(path, content);
        return;
    }
    expect(content).toBe(readGolden(path));
}

/** Compares `actual` with a golden another test owns; never writes it, `HERP_UPDATE_GOLDENS` or not. */
export function expectSameAsGolden(specUrl: string, name: string, actual: string): void {
    expect(contentOf(actual)).toBe(readGolden(goldenPath(specUrl, name)));
}
