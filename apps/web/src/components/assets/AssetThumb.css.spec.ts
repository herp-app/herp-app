/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * @file Spec that the file icon of an asset tile without a preview grows with the tile (60% of
 * `--thumb-size`), so a large tile shows no tiny icon. jsdom computes no sizes and Vitest hands the
 * web no CSS text, so the spec reads the CSS Module from disk (Node types for this file only).
 */

/** The declarations of the `.fileIcon` rule. */
function fileIconDeclarations(): string {
    // Vitest runs in the app folder; jsdom gives `import.meta.url` no file scheme.
    const css = readFileSync(join(process.cwd(), 'src/components/assets/AssetThumb.module.css'), 'utf-8')
        .replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = /\.fileIcon\s*\{([^}]*)\}/.exec(css);
    if (!rule) throw new Error('AssetThumb.module.css has no .fileIcon rule');
    return rule[1];
}

describe('AssetThumb file icon', () => {
    it('is 60% of the tile', () => {
        expect(fileIconDeclarations()).toMatch(/font-size:\s*calc\(var\(--thumb-size\)\s*\*\s*0\.6\)/);
    });
});
