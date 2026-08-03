import type { IParsedServiceRelease, IServiceRelease } from 'herp-types';
import * as yaml from 'js-yaml';
import Semver from 'semver';
import type { IMigrationRange } from './applyServiceMigrations.js';
import { consoleWarn } from '../utils/helper.js';

/**
 * The MDX-style frontmatter fence: a `---` line at the very top, the block, a closing `---` line,
 * and whatever follows.
 *
 * Anchored at position zero on purpose — a `---` further down a document is a thematic break, and
 * treating it as frontmatter would swallow half the note. The body group is optional so a file that
 * is nothing but frontmatter still matches.
 */
const FRONTMATTER = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n([\s\S]*))?$/;

/** Frontmatter keys the core gives its own meaning to; they do not repeat in `attributes`. */
const RECOGNISED_KEYS = ['title', 'date', 'breaking'];

/**
 * Split a note into its frontmatter and its markdown.
 *
 * Never throws. A note without frontmatter, and a note whose frontmatter is broken, both come back
 * as the whole file being the body — the fences included. Nothing is thrown away on a guess: the
 * author wrote those lines, and a note that silently lost half of itself because of a typo in its
 * own header would be worse than one that shows the typo.
 */
function splitFrontmatter(
    version: string,
    notes: string,
): { attributes: Record<string, string | number | boolean>; body: string } {
    // A file written on Windows or exported from an editor may carry a BOM, which would keep the
    // fence from sitting at position zero.
    const text = notes.replace(/^﻿/, '');

    const match = FRONTMATTER.exec(text);
    if (!match) {
        return { attributes: {}, body: text };
    }

    let parsed: unknown;
    try {
        // CORE_SCHEMA rather than the default one: it resolves exactly the primitives this can
        // carry and, crucially, leaves an unquoted `date: 2026-08-01` the string the author wrote
        // instead of turning it into a Date the core would then have to reformat.
        parsed = yaml.load(match[1], { schema: yaml.CORE_SCHEMA });
    } catch (e) {
        consoleWarn(
            `Release notes of version ${version} have unreadable frontmatter, rendering them as plain markdown: `
            + (e instanceof Error ? e.message : String(e)),
        );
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
            consoleWarn(`Release notes of version ${version} carry a non-scalar attribute "${key}", ignoring it`);
        }
    }

    return { attributes, body: match[2] ?? '' };
}

/**
 * Read one release note.
 *
 * Exported for the tests, and because it is the one place a service's prose meets the core's
 * expectations — every way that can go wrong is handled here rather than at the call sites.
 */
export function parseServiceRelease(release: IServiceRelease): IParsedServiceRelease {
    const { attributes, body } = splitFrontmatter(release.version, release.notes ?? '');

    const title = attributes.title !== undefined ? String(attributes.title) : undefined;
    const date = attributes.date !== undefined ? String(attributes.date) : undefined;

    // A quoted `breaking: "true"` is a service author being careful with yaml, not a service
    // declining to warn — but anything else, including a missing key, stays false. Inventing a
    // breaking change would make every release look dangerous and train operators to ignore the flag.
    const breaking = attributes.breaking === true
        || (typeof attributes.breaking === 'string' && attributes.breaking.trim().toLowerCase() === 'true');

    const rest = { ...attributes };
    for (const key of RECOGNISED_KEYS) {
        delete rest[key];
    }

    return {
        version: release.version,
        ...title ? { title } : {},
        ...date ? { date } : {},
        breaking,
        attributes: rest,
        body,
    };
}

/** Newest first — an operator reads what is about to happen before what led up to it. */
function byVersionDescending(a: IServiceRelease, b: IServiceRelease): number {
    return Semver.rcompare(a.version, b.version);
}

/**
 * The release notes that describe a given step.
 *
 * The same range as the migrations, with one deliberate difference: a **fresh installation** gets
 * the notes of the version being installed, where it gets no migrations at all. The reasoning that
 * makes replaying history pointless for migrations — the shipped configuration already is the target
 * state — says nothing about prose. What the operator is installing right now is worth reading; what
 * the versions before it changed is not.
 *
 * Exported for the tests, alongside {@link selectMigrations}, for the same reason: the interesting
 * cases are far easier to pin down here than through an installation.
 */
export function selectReleases(
    releases: Array<IServiceRelease> | undefined,
    range: IMigrationRange,
): Array<IParsedServiceRelease> {
    if (!releases?.length) {
        return [];
    }

    // A fresh installation: exactly the one note, matched as a plain string so a service that
    // versions itself outside semver ("v1", a date) still gets its notes read.
    if (!range.from) {
        return releases
            .filter((release) => release.version === range.to)
            .map(parseServiceRelease);
    }

    // Without two comparable versions there is no range. Unlike the migrations, where this is a
    // safety measure, here it simply means the core cannot tell which notes lie in between.
    if (!Semver.valid(range.from) || !Semver.valid(range.to) || Semver.lt(range.to, range.from)) {
        return [];
    }

    const from = range.from;
    return releases
        .filter((release) => Semver.valid(release.version))
        .filter((release) => Semver.gt(release.version, from) && Semver.lte(release.version, range.to))
        .sort(byVersionDescending)
        .map(parseServiceRelease);
}
