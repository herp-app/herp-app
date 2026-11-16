import type { IAppRelease } from 'herp-types';
import { parseAppRelease, selectReleases } from './appReleases.js';

/**
 * @file Tests the release notes of an app: how one release file is read, and which releases are
 * picked for a range of versions.
 */


describe('parseAppRelease', () => {

    const release = (notes: string, version = '1.1.0'): IAppRelease => ({ version, notes });


    it('reads the frontmatter and keeps the markdown below it', () => {
        const parsed = parseAppRelease(release([
            '---',
            'title: Faster label printing',
            'date: 2026-08-01',
            'breaking: true',
            '---',
            '',
            '# What changed',
            '',
            'Labels now print in one pass.',
        ].join('\n')));

        expect(parsed.title).toBe('Faster label printing');
        expect(parsed.date).toBe('2026-08-01');
        expect(parsed.breaking).toBe(true);
        expect(parsed.body).toBe('\n# What changed\n\nLabels now print in one pass.');
    });


    // A date is the one attribute yaml would happily turn into something else. The author wrote a
    // format; the core has no business reformatting it.
    it('leaves an unquoted date the string it was written as', () => {
        const parsed = parseAppRelease(release('---\ndate: 2026-08-01\n---\nText'));
        expect(parsed.date).toBe('2026-08-01');
    });


    it('treats a note without frontmatter as plain markdown', () => {
        const parsed = parseAppRelease(release('# Just a heading\n\nAnd a paragraph.'));

        expect(parsed.body).toBe('# Just a heading\n\nAnd a paragraph.');
        expect(parsed.title).toBeUndefined();
        expect(parsed.breaking).toBe(false);
        expect(parsed.attributes).toEqual({});
    });


    // Release notes inform, they never gate an update — so an app must not be able to fail one
    // by mistyping its own changelog.
    it('degrades a broken frontmatter block to plain markdown instead of throwing', () => {
        const broken = '---\ntitle: "unclosed\n  bad: [indent\n---\n\nThe actual notes.';

        const parsed = parseAppRelease(release(broken));

        expect(parsed.body).toBe(broken);
        expect(parsed.breaking).toBe(false);
        expect(parsed.attributes).toEqual({});
    });


    it('degrades a frontmatter block that is not a mapping', () => {
        const parsed = parseAppRelease(release('---\njust a string\n---\n\nNotes.'));
        expect(parsed.body).toBe('---\njust a string\n---\n\nNotes.');
        expect(parsed.attributes).toEqual({});
    });


    // A `---` further down a document is a thematic break; reading it as frontmatter would swallow
    // everything above it.
    it('only reads a fence that sits at the very top', () => {
        const notes = 'Intro paragraph.\n\n---\n\ntitle: not frontmatter\n\n---\n\nMore text.';
        const parsed = parseAppRelease(release(notes));

        expect(parsed.body).toBe(notes);
        expect(parsed.title).toBeUndefined();
    });


    it('marks a version breaking only on an explicit affirmative', () => {
        expect(parseAppRelease(release('---\nbreaking: true\n---\nx')).breaking).toBe(true);
        expect(parseAppRelease(release('---\nbreaking: "true"\n---\nx')).breaking).toBe(true);
        expect(parseAppRelease(release('---\nbreaking: false\n---\nx')).breaking).toBe(false);
        expect(parseAppRelease(release('---\nbreaking: maybe\n---\nx')).breaking).toBe(false);
        expect(parseAppRelease(release('---\ntitle: x\n---\nx')).breaking).toBe(false);
    });


    it('keeps an app\'s own attributes and drops the ones it interprets', () => {
        const parsed = parseAppRelease(release([
            '---',
            'title: Something',
            'breaking: false',
            'ticket: OPS-1234',
            'rollout: 3',
            '---',
            'Notes.',
        ].join('\n')));

        expect(parsed.attributes).toEqual({ ticket: 'OPS-1234', rollout: 3 });
    });


    // A mapping or a list has nowhere to go in a flat attribute map, and dropping it must not take
    // the rest of the frontmatter with it.
    it('ignores a non-scalar attribute without losing the others', () => {
        const parsed = parseAppRelease(release('---\ntitle: Kept\nauthors:\n  - a\n  - b\n---\nNotes.'));

        expect(parsed.title).toBe('Kept');
        expect(parsed.attributes).toEqual({});
    });


    it('handles a note that is nothing but frontmatter', () => {
        const parsed = parseAppRelease(release('---\ntitle: Only\n---'));

        expect(parsed.title).toBe('Only');
        expect(parsed.body).toBe('');
    });


    it('handles an empty note', () => {
        const parsed = parseAppRelease({ version: '1.0.0', notes: '' });

        expect(parsed.body).toBe('');
        expect(parsed.breaking).toBe(false);
    });
});


describe('selectReleases', () => {

    const release = (version: string): IAppRelease => ({ version, notes: `# ${version}` });

    const ALL = [release('1.1.0'), release('1.2.0'), release('1.3.0'), release('2.0.0')];
    const versions = (selected: Array<{ version: string }>) => selected.map((entry) => entry.version);


    // Unlike the migrations, which get nothing on a fresh installation: what is being installed
    // right now is worth reading, the versions before it are not.
    it('returns the notes of the version being installed on a fresh installation', () => {
        expect(versions(selectReleases(ALL, { to: '1.3.0' }))).toEqual(['1.3.0']);
    });


    it('returns nothing on a fresh installation of a version that ships no notes', () => {
        expect(selectReleases(ALL, { to: '1.4.0' })).toEqual([]);
    });


    // Matched as a plain string, so an app versioning itself outside semver still gets read.
    it('matches a non-semver version by name on a fresh installation', () => {
        expect(versions(selectReleases([release('v1')], { to: 'v1' }))).toEqual(['v1']);
    });


    it('returns every version an update crosses, newest first', () => {
        expect(versions(selectReleases(ALL, { from: '1.1.0', to: '2.0.0' })))
            .toEqual(['2.0.0', '1.3.0', '1.2.0']);
    });


    it('treats the boundaries as installed-exclusive and target-inclusive', () => {
        expect(versions(selectReleases(ALL, { from: '1.2.0', to: '1.3.0' }))).toEqual(['1.3.0']);
    });


    it('returns nothing when the versions are equal', () => {
        expect(selectReleases(ALL, { from: '1.3.0', to: '1.3.0' })).toEqual([]);
    });


    it('returns nothing on a downgrade', () => {
        expect(selectReleases(ALL, { from: '2.0.0', to: '1.1.0' })).toEqual([]);
    });


    it('returns nothing when a version is not comparable', () => {
        expect(selectReleases(ALL, { from: 'v1', to: '2.0.0' })).toEqual([]);
        expect(selectReleases(ALL, { from: '1.0.0', to: 'latest' })).toEqual([]);
    });


    // A releases folder may hold a file whose name is not a version at all — a README dropped in
    // beside the notes. It simply never lies in a range.
    it('skips entries whose version is not comparable', () => {
        expect(versions(selectReleases([...ALL, release('README')], { from: '1.3.0', to: '2.0.0' })))
            .toEqual(['2.0.0']);
    });


    it('handles an app that ships no notes at all', () => {
        expect(selectReleases(undefined, { from: '1.0.0', to: '2.0.0' })).toEqual([]);
        expect(selectReleases([], { to: '1.0.0' })).toEqual([]);
    });


    it('returns the notes parsed, not raw', () => {
        const withFrontmatter: IAppRelease = {
            version: '2.0.0',
            notes: '---\nbreaking: true\n---\nRe-print your labels.',
        };

        const [parsed] = selectReleases([withFrontmatter], { from: '1.0.0', to: '2.0.0' });

        expect(parsed.breaking).toBe(true);
        expect(parsed.body).toBe('Re-print your labels.');
    });
});
