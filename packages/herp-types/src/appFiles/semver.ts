/**
 * @file Semantic versions as the app files need them.
 * The pattern a version must match and the "a is greater than b" compare.
 * Internal to this folder, not part of the barrel.
 */

/**
 * Semantic version, MAJOR.MINOR.PATCH with optional pre-release/build. Checked at authoring time
 * because everything version-keyed degrades *silently* on the core side otherwise: a manifest at
 * `v1.1.0` installs cleanly and then never selects a migration or a release note again.
 */
export const SEMVER_PATTERN = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/;

const semverParts = (version: string): { numbers: [number, number, number]; prerelease: Array<string> } => {
    const match = SEMVER_PATTERN.exec(version);
    return {
        numbers: match ? [Number(match[1]), Number(match[2]), Number(match[3])] : [0, 0, 0],
        prerelease: match?.[4] ? match[4].split('.') : [],
    };
};

/**
 * Full-precedence "a > b", pre-release identifiers included — the same order node-semver applies on
 * the core side. Numbers alone are not enough here: a manifest at `1.1.0-rc.1` shipping a migration
 * for `1.1.0` is numerically equal but the migration lies *beyond* the manifest, which is exactly
 * what this gate exists to catch.
 */
export const semverGreater = (a: string, b: string): boolean => {
    const left = semverParts(a);
    const right = semverParts(b);

    for (let i = 0; i < 3; i++) {
        if (left.numbers[i] !== right.numbers[i]) return left.numbers[i] > right.numbers[i];
    }

    // Equal numbers: a release outranks any of its pre-releases.
    if (!left.prerelease.length) return right.prerelease.length > 0;
    if (!right.prerelease.length) return false;

    // Both pre-releases: identifier by identifier — numerics compare numerically and rank below
    // alphanumerics; when one runs out of identifiers first, the longer one is greater.
    for (let i = 0; i < Math.max(left.prerelease.length, right.prerelease.length); i++) {
        const l = left.prerelease[i];
        const r = right.prerelease[i];
        if (l === undefined) return false;
        if (r === undefined) return true;
        if (l === r) continue;

        const lNumeric = /^\d+$/.test(l);
        const rNumeric = /^\d+$/.test(r);
        if (lNumeric && rNumeric) return Number(l) > Number(r);
        if (lNumeric !== rNumeric) return !lNumeric;
        return l > r;
    }
    return false;
};
