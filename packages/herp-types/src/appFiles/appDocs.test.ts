import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { IAppManifest } from '../IAppManifest.js';
import type { IAppFile } from './index.js';
import {
    DEFAULT_DOCS_PATH,
    DEFAULT_PATHS,
    MAX_DOC_IMAGE_BYTES,
    appDocsFromFiles,
    docsPathOf,
    parseAppDocPage,
    readmeCandidatesOf,
    releaseImageRefsOf,
    splitFrontmatter,
    validateReleaseImage,
} from './index.js';

/**
 * @file The package rules for the readme and the documentation of an app, shared by the SDK and the
 * core: where they are looked for, that the docs need `docs/index.md`, how image refs resolve
 * relative to the page, what a declared but missing or escaping path means, and how a page gets
 * its title (also on long crafted lines, in linear time).
 */

const MANIFEST: IAppManifest = {
    name: 'mail',
    label: 'Mail',
    hid: 'App.6aec6d2a2593b058f84476b5',
    bundle: 'Bundle.6aec6d2a2593b058f84476b5',
    version: '1.0.0',
};

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString('base64');

const md = (name: string, content: string): IAppFile => ({ name, content });

describe('docs paths', () => {
    it('is not a default path, so an install never reads the docs folder', () => {
        assert.equal(Object.values(DEFAULT_PATHS).includes(DEFAULT_DOCS_PATH as never), false);
    });

    it('uses docs unless the manifest names another folder', () => {
        assert.equal(docsPathOf(MANIFEST), 'docs');
        assert.equal(docsPathOf({ ...MANIFEST, paths: { docs: 'handbook' } }), 'handbook');
    });

    it('looks for the readme by convention, or only for the declared one', () => {
        assert.deepEqual(readmeCandidatesOf(MANIFEST), ['README.md', 'Readme.md', 'readme.md']);
        assert.deepEqual(readmeCandidatesOf({ ...MANIFEST, readme: 'docs/intro.md' }), ['docs/intro.md']);
    });
});

describe('releaseImageRefsOf with a base folder', () => {
    it('keeps today\'s answer without a base', () => {
        assert.deepEqual(releaseImageRefsOf('![a](shot.png) ![b](./b.png) ![c](../c.png) ![d](https://x/d.png)'), ['shot.png', 'b.png']);
    });

    it('resolves refs relative to the page and drops escapes out of the root', () => {
        const markdown = '![a](a.png) ![b](../images/b.png) ![c](../../c.png)';
        assert.deepEqual(releaseImageRefsOf(markdown, 'guide'), ['guide/a.png', 'images/b.png']);
    });
});

describe('validateReleaseImage with a kind', () => {
    it('names the kind in its errors', () => {
        assert.throws(() => validateReleaseImage('a.txt', PNG, 'src', 'documentation image'), /a documentation image is svg, png/);
        assert.throws(() => validateReleaseImage('a.png', '', 'src', 'documentation image'), /documentation image "a.png" is empty/);
    });

    it('keeps the release-note wording by default', () => {
        assert.throws(() => validateReleaseImage('a.txt', PNG, 'src'), /a release-note image is svg, png/);
    });

    it('takes its own size limit', () => {
        const big = Buffer.alloc(600 * 1024, 1);
        big.set([0x89, 0x50, 0x4e, 0x47]);
        assert.throws(() => validateReleaseImage('a.png', big.toString('base64'), 'src'), /limit/);
        assert.equal(validateReleaseImage('a.png', big.toString('base64'), 'src', 'documentation image', MAX_DOC_IMAGE_BYTES).path, 'a.png');
    });
});

describe('appDocsFromFiles', () => {
    it('reads the pages only when index.md is there, index first', () => {
        const docs = appDocsFromFiles(MANIFEST, {
            docs: [md('setup.md', '# Setup'), md('index.md', '# Start'), md('guide/use.md', 'Use'), md('logo.png', PNG), md('notes.txt', 'x')],
        });
        assert.deepEqual(docs.pages?.map((page) => page.name), ['index.md', 'guide/use.md', 'setup.md']);
    });

    it('has no pages without index.md, and no error', () => {
        assert.equal(appDocsFromFiles(MANIFEST, { docs: [md('setup.md', '# Setup')] }).pages, undefined);
        assert.equal(appDocsFromFiles(MANIFEST, {}).pages, undefined);
    });

    it('fails for a declared docs folder or readme that is missing', () => {
        assert.throws(() => appDocsFromFiles({ ...MANIFEST, paths: { docs: 'handbook' } }, {}), /paths.docs/);
        assert.throws(() => appDocsFromFiles({ ...MANIFEST, readme: 'INFO.md' }, {}), /readme/);
    });

    it('collects the image refs of readme and pages, scoped and resolved relative to each page', () => {
        const docs = appDocsFromFiles(MANIFEST, {
            readme: md('Readme.md', '![a](assets/a.png) ![x](../x.png)'),
            docs: [
                md('index.md', '![b](b.png)'),
                md('guide/use.md', '![c](../images/c.png) ![d](../../d.png) ![e](https://x/e.png)'),
            ],
        });
        assert.equal(docs.readme?.name, 'Readme.md');
        assert.deepEqual(docs.imageRefs, ['readme/assets/a.png', 'docs/b.png', 'docs/images/c.png']);
    });

    it('fails for a declared readme outside the app folder', () => {
        assert.throws(() => appDocsFromFiles({ ...MANIFEST, readme: '../other/README.md' }, { readme: md('../other/README.md', 'x') }), /inside/);
        assert.throws(() => appDocsFromFiles({ ...MANIFEST, readme: '/etc/README.md' }, { readme: md('/etc/README.md', 'x') }), /inside/);
    });

    it('resolves the refs of a declared readme in a subfolder relative to it', () => {
        const docs = appDocsFromFiles({ ...MANIFEST, readme: './about/intro.md' }, {
            readme: md('./about/intro.md', '![a](a.png) ![b](../b.png)'),
        });
        assert.equal(docs.readme?.name, 'about/intro.md');
        assert.deepEqual(docs.imageRefs, ['readme/about/a.png', 'readme/b.png']);
    });
});

describe('parseAppDocPage', () => {
    it('takes the title from the frontmatter, then from the first heading', () => {
        assert.deepEqual(parseAppDocPage(md('a.md', '---\ntitle: Getting started\n---\nText')), { name: 'a.md', title: 'Getting started', body: 'Text' });
        assert.deepEqual(parseAppDocPage(md('b.md', 'Intro\n\n# Setup the app\n\nText')), { name: 'b.md', title: 'Setup the app', body: 'Intro\n\n# Setup the app\n\nText' });
        assert.deepEqual(parseAppDocPage(md('c.md', 'Only text')), { name: 'c.md', body: 'Only text' });
    });

    it('strips closing # characters and spaces from the heading', () => {
        assert.equal(parseAppDocPage(md('a.md', '#   Setup  ##  \nText')).title, 'Setup');
        assert.equal(parseAppDocPage(md('a.md', '#\tSetup\r\nText')).title, 'Setup');
        assert.equal(parseAppDocPage(md('a.md', '#Setup\n# Real')).title, 'Real');
        assert.equal(parseAppDocPage(md('a.md', '## Second level\n# Real')).title, 'Real');
        assert.equal(parseAppDocPage(md('a.md', '# Using C#')).title, 'Using C#');
    });

    it('skips headings inside code fences', () => {
        const body = '```sh\n# install the app\nnpm i\n```\n~~~\n# not this\n~~~\n# Install';
        assert.equal(parseAppDocPage(md('a.md', body)).title, 'Install');
    });

    // The core runs this on text from packages nobody has agreed to yet. A backtracking regex
    // took seconds on a line like this.
    it('stays fast on a very long line of spaces or # characters', () => {
        const started = Date.now();
        parseAppDocPage(md('a.md', `# a${' '.repeat(200_000)}x`));
        parseAppDocPage(md('b.md', `# a${'#'.repeat(200_000)}x`));
        parseAppDocPage(md('c.md', `# a${' #'.repeat(100_000)}`));
        assert.ok(Date.now() - started < 200, `took ${Date.now() - started} ms`);
    });
});

describe('splitFrontmatter', () => {
    it('keeps a broken frontmatter as body and says why', () => {
        const warnings: Array<string> = [];
        const result = splitFrontmatter('---\ntitle: [\n---\nBody', (message) => warnings.push(message));
        assert.equal(result.body, '---\ntitle: [\n---\nBody');
        assert.equal(warnings.length, 1);
    });

    it('drops nested values with a warning', () => {
        const warnings: Array<string> = [];
        const result = splitFrontmatter('---\ntitle: A\nlist: [1, 2]\n---\nBody', (message) => warnings.push(message));
        assert.deepEqual(result, { attributes: { title: 'A' }, body: 'Body' });
        assert.equal(warnings.length, 1);
    });
});
