import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { relativeDirOf, resolveRelativeRef } from './index.js';

/**
 * @file How a link or image in a markdown page of an app package is resolved: relative to the page,
 * normalised against the root of its folder, and dropped when it is not a plain relative path or
 * when it leaves the root.
 */

describe('resolveRelativeRef', () => {
    it('resolves a ref relative to the page folder', () => {
        assert.equal(resolveRelativeRef('', 'shot.png'), 'shot.png');
        assert.equal(resolveRelativeRef('', './shot.png'), 'shot.png');
        assert.equal(resolveRelativeRef('guide', 'shot.png'), 'guide/shot.png');
        assert.equal(resolveRelativeRef('guide/setup', '../images/a.png'), 'guide/images/a.png');
        assert.equal(resolveRelativeRef('guide', '../index.md'), 'index.md');
        assert.equal(resolveRelativeRef('', 'a//b/./c.png'), 'a/b/c.png');
    });

    it('drops a ref that leaves the root', () => {
        assert.equal(resolveRelativeRef('', '../secret.png'), undefined);
        assert.equal(resolveRelativeRef('guide', '../../secret.png'), undefined);
        assert.equal(resolveRelativeRef('guide/../..', 'a.png'), undefined);
    });

    it('drops what is not a plain relative path', () => {
        for (const ref of ['', '   ', 'https://example.com/a.png', 'javascript:alert(1)', 'herp-menu://x', 'data:image/png;base64,AA', '//cdn.example.com/a.png', '/etc/passwd', '#anchor', '<a.png>', 'a\\b.png', '.', './']) {
            assert.equal(resolveRelativeRef('guide', ref), undefined, ref);
        }
    });
});

describe('relativeDirOf', () => {
    it('gives the folder of a file name, empty at the root', () => {
        assert.equal(relativeDirOf('index.md'), '');
        assert.equal(relativeDirOf('guide/setup.md'), 'guide');
        assert.equal(relativeDirOf('a/b/c.md'), 'a/b');
    });
});
