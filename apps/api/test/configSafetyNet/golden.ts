import * as Fs from 'fs';
import * as Path from 'path';
import { fileURLToPath } from 'node:url';
import { expect } from '@jest/globals';

/**
 * @file Golden files of the configuration safety net: a spec renders what the code does today as
 * text and compares it byte for byte with `goldens/<name>` next to the spec. A missing golden fails;
 * `HERP_UPDATE_GOLDENS=1` (re)writes them — only ever followed by reading the diff, because a
 * golden that was regenerated without review proves nothing.
 */

const UPDATE = process.env.HERP_UPDATE_GOLDENS === '1';

/** The path of a golden of the spec at `specUrl` (`import.meta.url`). */
export function goldenPath(specUrl: string, name: string): string {
    return Path.join(Path.dirname(fileURLToPath(specUrl)), 'goldens', name);
}

/** Compares `actual` with the golden, or writes it when `HERP_UPDATE_GOLDENS=1`. */
export function expectGolden(specUrl: string, name: string, actual: string): void {
    const path = goldenPath(specUrl, name);
    const content = actual.endsWith('\n') ? actual : `${actual}\n`;
    if (UPDATE) {
        Fs.mkdirSync(Path.dirname(path), { recursive: true });
        Fs.writeFileSync(path, content);
        return;
    }
    if (!Fs.existsSync(path)) {
        throw new Error(`Golden ${path} is missing — run the spec once with HERP_UPDATE_GOLDENS=1 and review what it wrote.`);
    }
    expect(content).toBe(Fs.readFileSync(path, 'utf-8'));
}
