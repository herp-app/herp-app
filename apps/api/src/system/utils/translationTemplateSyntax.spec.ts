import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * @file Guards the translation templates written in the api's source: `{{t(<text>)}}` needs its
 * closing parenthesis, or the text is never translated and the raw template reaches the role
 * editor and the permission errors (as `{{t(productVariant}}`).
 */

/** A `{{t(${…}}}` template whose `)` is missing. */
const BROKEN_TEMPLATE = /\{\{t\(\$\{[^}]*\}\}\}/;

function sourceFiles(directory: string): string[] {
    return readdirSync(directory).flatMap((entry) => {
        const path = join(directory, entry);
        if (statSync(path).isDirectory()) { return sourceFiles(path); }
        return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : [];
    });
}

describe('translation templates in the api source', () => {
    it('close every {{t(…)}} they open', () => {
        const broken = sourceFiles(join(process.cwd(), 'src')).flatMap((file) =>
            readFileSync(file, 'utf8').split('\n')
                .map((line, index) => ({ line, at: `${file.slice(process.cwd().length + 1)}:${index + 1}` }))
                .filter(({ line }) => BROKEN_TEMPLATE.test(line))
                .map(({ at }) => at));
        expect(broken).toEqual([]);
    });
});
