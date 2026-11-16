import * as yaml from 'js-yaml';

/**
 * @file Split a markdown file of an app package into its frontmatter and its body. Release notes
 * and documentation pages both use it, in the core and in the SDK.
 */

/**
 * The MDX-style frontmatter fence: a `---` line at the very top, the block, a closing `---` line,
 * and whatever follows.
 *
 * Anchored at position zero on purpose — a `---` further down a document is a thematic break, and
 * treating it as frontmatter would swallow half the note. The body group is optional so a file that
 * is nothing but frontmatter still matches.
 */
const FRONTMATTER = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n([\s\S]*))?$/;

/** A frontmatter as a flat map, and the markdown below it. */
export interface ISplitFrontmatter {
    attributes: Record<string, string | number | boolean>;
    body: string;
}

/**
 * Split a file into its frontmatter and its markdown.
 *
 * Never throws. A file without frontmatter, and a file whose frontmatter is broken, both come back
 * as the whole file being the body — the fences included. Nothing is thrown away on a guess: the
 * author wrote those lines, and a note that silently lost half of itself because of a typo in its
 * own header would be worse than one that shows the typo. `onWarning` hears what was not used.
 */
export function splitFrontmatter(content: string, onWarning?: (message: string) => void): ISplitFrontmatter {
    // A file written on Windows or exported from an editor may carry a BOM, which would keep the
    // fence from sitting at position zero.
    const text = content.replace(/^﻿/, '');

    const match = FRONTMATTER.exec(text);
    if (!match) {
        return { attributes: {}, body: text };
    }

    let parsed: unknown;
    try {
        // CORE_SCHEMA rather than the default one: it resolves exactly the primitives this can
        // carry and, crucially, leaves an unquoted `date: 2026-08-01` the string the author wrote
        // instead of turning it into a Date the reader would then have to reformat.
        parsed = yaml.load(match[1], { schema: yaml.CORE_SCHEMA });
    } catch (e) {
        onWarning?.(`unreadable frontmatter, rendering it as plain markdown: ${e instanceof Error ? e.message : String(e)}`);
        return { attributes: {}, body: text };
    }

    // A scalar or a list where a mapping was expected is as unusable as a syntax error.
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { attributes: {}, body: text };
    }

    const attributes: Record<string, string | number | boolean> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
            attributes[key] = value;
            continue;
        }
        // Nested structures have no place to go in a flat attribute map, and `key:` with nothing
        // after it is not an attribute at all.
        if (value !== null && value !== undefined) {
            onWarning?.(`a non-scalar attribute "${key}", ignoring it`);
        }
    }

    return { attributes, body: match[2] ?? '' };
}
