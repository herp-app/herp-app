import type { IParsedAppRelease, IAppRelease } from 'herp-types';
import { splitFrontmatter } from 'herp-types/app';
import Semver from 'semver';
import type { IMigrationRange } from '../configuration/applyAppMigrations.js';
import { consoleWarn } from '../../utils/helper.js';

/**
 * @file Read the release notes of an app (frontmatter and body) and pick the notes of one step:
 * a fresh install, an update, or the version that runs for the page of the app. The frontmatter is
 * split by the shared `splitFrontmatter` in herp-types, which the documentation pages use too.
 */

/** Frontmatter keys the core gives its own meaning to; they do not repeat in `attributes`. */
const RECOGNISED_KEYS = ['title', 'date', 'breaking'];

/**
 * Read one release note.
 *
 * Exported for the tests, and because it is the one place an app's prose meets the core's
 * expectations — every way that can go wrong is handled here rather than at the call sites.
 */
export function parseAppRelease(release: IAppRelease): IParsedAppRelease {
    const { attributes, body } = splitFrontmatter(
        release.notes ?? '',
        (message) => consoleWarn(`Release notes of version ${release.version} have ${message}`),
    );

    const title = attributes.title !== undefined ? String(attributes.title) : undefined;
    const date = attributes.date !== undefined ? String(attributes.date) : undefined;

    // A quoted `breaking: "true"` is an app author being careful with yaml, not an app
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
function byVersionDescending(a: IAppRelease, b: IAppRelease): number {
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
    releases: Array<IAppRelease> | undefined,
    range: IMigrationRange,
): Array<IParsedAppRelease> {
    if (!releases?.length) {
        return [];
    }

    // A fresh installation: exactly the one note, matched as a plain string so an app that
    // versions itself outside semver ("v1", a date) still gets its notes read.
    if (!range.from) {
        return releases
            .filter((release) => release.version === range.to)
            .map(parseAppRelease);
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
        .map(parseAppRelease);
}
