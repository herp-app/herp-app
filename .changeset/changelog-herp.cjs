/**
 * Changelog formatter for the core.
 *
 * A changeset summary carries an audience tag per line (`user:` / `admin:` /
 * `dev:`, see docs/RELEASING.md) which `scripts/buildReleaseNotes.mjs` uses to
 * split the in-product notes. The tag is routing information, not part of the
 * note — this wrapper strips it so the generated CHANGELOG reads as prose,
 * while everything else stays the stock changesets rendering.
 */
const defaultChangelog = require('@changesets/cli/changelog').default;

/** An audience tag at the start of a line, optionally behind a list marker. */
const AUDIENCE_TAG = /^([ \t]*(?:[-*+][ \t]+)?)(?:user|admin|dev)[ \t]*:[ \t]*/gim;

async function getReleaseLine(changeset, type, options) {
    const summary = String(changeset.summary ?? '').replace(AUDIENCE_TAG, '$1');
    return defaultChangelog.getReleaseLine({ ...changeset, summary }, type, options);
}

module.exports = {
    getReleaseLine,
    getDependencyReleaseLine: defaultChangelog.getDependencyReleaseLine,
};
