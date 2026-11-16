import { PassThrough } from "node:stream";
import * as tar from "tar-stream";
import { readImageArchive } from "./readImageArchive.js";

/**
 * @file Spec of the one place where content from an untrusted image enters the core. Written
 * against real tar streams rather than a stubbed parser: what is being tested is what a hostile
 * archive can make the reader do, and a stub would only reproduce what I already assumed it does.
 * A filter skips files the caller does not want, and they do not count against the limits.
 */
describe("readImageArchive", () => {

    /** Build a tar stream. An entry with `type` set exercises the non-file cases. */
    function archive(entries: Array<{ name: string; content?: string; type?: tar.Headers["type"]; linkname?: string }>): NodeJS.ReadableStream {
        const pack = tar.pack();

        for (const entry of entries) {
            pack.entry({ name: entry.name, type: entry.type ?? 'file', linkname: entry.linkname }, entry.content ?? '');
        }
        pack.finalize();
        return pack as unknown as NodeJS.ReadableStream;
    }


    // `pipe` does not forward source errors to its destination: without watching the source, a
    // daemon connection dropping mid-transfer would leave the read pending forever — and with it
    // the install request or provisioning job that awaits it.
    it("fails instead of hanging when the source stream errors mid-transfer", async () => {
        const source = new PassThrough();
        const pending = readImageArchive(source, '/repo/apps/apps/shipping/config');

        source.emit('error', new Error('daemon connection lost'));

        await expect(pending).rejects.toThrow('daemon connection lost');
    });


    it("names files relative to the directory that was asked for", async () => {
        const files = await readImageArchive(archive([
            { name: 'config/carrier.field.yml', content: 'type: field' },
            { name: 'config/forms/carrier.form.yml', content: 'type: form' },
        ]), '/repo/apps/apps/shipping/config');

        expect(files).toEqual([
            { name: 'carrier.field.yml', content: 'type: field' },
            { name: 'forms/carrier.form.yml', content: 'type: form' },
        ]);
    });


    // Bytes must survive as bytes: a png decoded as utf8 is destroyed. Binary files come back
    // base64 and say so.
    it("carries a png as base64 instead of mangling it through utf8", async () => {
        const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff, 0xfe, 0x80]);
        const pack = tar.pack();
        pack.entry({ name: 'icon.png' }, pngBytes);
        pack.finalize();

        const files = await readImageArchive(pack as unknown as NodeJS.ReadableStream, '/repo/app/icon.png');

        expect(files).toHaveLength(1);
        expect(files[0].encoding).toBe('base64');
        expect(Buffer.from(files[0].content, 'base64').equals(pngBytes)).toBe(true);
    });


    // Asking for a single file yields one entry named after the file itself — there is nothing
    // below it to be relative to.
    it("reads a single file", async () => {
        const files = await readImageArchive(archive([
            { name: 'manifest.yml', content: 'name: shipping.herp.app' },
        ]), '/repo/apps/apps/shipping/manifest.yml');

        expect(files).toEqual([{ name: 'manifest.yml', content: 'name: shipping.herp.app' }]);
    });


    // The classic way out of the directory one was given. Nothing writes to disk here, but a name
    // that escapes would still be handed on as if it belonged to the app.
    it("drops entries that walk out of the requested directory", async () => {
        const files = await readImageArchive(archive([
            { name: 'config/../../../etc/passwd', content: 'root:x:0:0' },
            { name: 'config/ok.yml', content: 'type: field' },
        ]), '/srv/config');

        expect(files).toEqual([{ name: 'ok.yml', content: 'type: field' }]);
    });


    it("drops an absolute entry name", async () => {
        const files = await readImageArchive(archive([
            { name: '/etc/shadow', content: 'secret' },
        ]), '/srv/config');

        expect(files).toEqual([]);
    });


    // A symlink is how an archive points at something it was never given. Only plain files are read.
    it("ignores everything that is not a regular file", async () => {
        const files = await readImageArchive(archive([
            { name: 'config/subfolder', type: 'directory' },
            { name: 'config/link.yml', type: 'symlink', linkname: '/etc/passwd' },
            { name: 'config/real.yml', content: 'type: field' },
        ]), '/srv/config');

        expect(files).toEqual([{ name: 'real.yml', content: 'type: field' }]);
    });


    // An image can be any size. Reading it whole into memory on the core's word is how one app
    // takes down the whole instance.
    it("refuses an archive larger than a configuration could plausibly be", async () => {
        const entries = Array.from({ length: 10 }, (_, index) => ({
            name: `config/big-${index}.yml`,
            content: 'x'.repeat(1024 * 1024),
        }));

        await expect(readImageArchive(archive(entries), '/srv/config')).rejects.toThrow(/not an app configuration/);
    });


    // The docs folder of an app may hold many big screenshots. Only its pages are read as a
    // folder, so the images must not count against the limit there.
    it("skips the files the filter does not want, without counting their bytes", async () => {
        const entries = [
            ...Array.from({ length: 10 }, (_, index) => ({ name: `docs/shot-${index}.png`, content: 'x'.repeat(1024 * 1024) })),
            { name: 'docs/index.md', content: '# Start' },
        ];

        const files = await readImageArchive(archive(entries), '/srv/docs', (name) => name.endsWith('.md'));

        expect(files).toEqual([{ name: 'index.md', content: '# Start' }]);
    });


    it("stops collecting after too many entries", async () => {
        const entries = Array.from({ length: 2100 }, (_, index) => ({ name: `config/f-${index}.yml`, content: 'a' }));

        const files = await readImageArchive(archive(entries), '/srv/config');

        expect(files).toHaveLength(2000);
    });


    it("says nothing about an empty directory", async () => {
        expect(await readImageArchive(archive([]), '/srv/config')).toEqual([]);
    });
});
