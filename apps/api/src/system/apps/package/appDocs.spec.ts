import { jest } from '@jest/globals';
import Axios from 'axios';
import type { IAppDocs } from 'herp-types';
import type { IAppFile } from 'herp-types/app';
import { APP_HID, IMAGE, WORKDIR, packageImage } from '../../../../test/appsHarness.js';
import type App from '../model/App.js';
import FakeContainerRuntime from '../../../../test/FakeContainerRuntime.js';
import AppError from '../AppError.js';
import { getAppDocs } from './appDocs.js';

/**
 * @file Spec of reading the readme, the documentation and the release note of the running version
 * for the page of one app. A managed app is read out of the image its container runs (by image id,
 * not by the tag, which may already point at a newer pulled version), and cached by that id. Without
 * a container the tag is read and cached by the id it points at. Failures of a broken package are
 * cached too, and requests at the same time share one read. The docs folder is read only with
 * `index.md`, and a part that breaks a read limit drops out alone. An external app is asked on
 * `GET /install/docs` and `GET /install`. A 404 (an older SDK) or an app that does not answer means
 * no docs, not an error. Only a declared readme or docs folder that is missing is an error.
 */

const RUNNING = `sha256:${'1'.repeat(64)}`;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString('base64');

const md = (name: string, content: string): IAppFile => ({ name, content });
const png = (name: string): IAppFile => ({ name, content: PNG, encoding: 'base64' });

describe('getAppDocs', () => {

    let runtime: FakeContainerRuntime;
    let docsCache: Map<string, Promise<IAppDocs>>;
    let app: Partial<App>;

    const host = () => ({
        requireAppById: (id: string): App => {
            expect(id).toBe(APP_HID);
            return app as App;
        },
        containerRuntime: runtime,
        docsCache,
    });

    const reads = () => runtime.calls.filter((call) => call.op === 'readFiles').length;

    /** A managed app whose container runs `IMAGE`, which points at the image id RUNNING. */
    const runningManaged = async () => {
        runtime.imageIds.set(IMAGE, RUNNING);
        const { containerId } = await runtime.run({ image: IMAGE, name: 'shipping-svc' });
        app = { managed: true, image: IMAGE, containerId, host: 'shipping-svc', port: 6100, version: '1.0.0' };
    };

    beforeEach(() => {
        runtime = new FakeContainerRuntime();
        docsCache = new Map();
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    describe('of a managed app', () => {
        it('reads readme, docs pages and the release of the running version from the running image', async () => {
            await runningManaged();
            packageImage(runtime, {}, {
                'Readme.md': [md('Readme.md', '# Shipping\n\n![logo](assets/logo.png)')],
                'assets/logo.png': [png('logo.png')],
                docs: [md('index.md', '# Start\n\n[setup](guide/setup.md)'), md('guide/setup.md', '---\ntitle: Setup\n---\n![a](../images/a.png) ![x](../../x.png)'), png('images/a.png')],
                releases: [md('1.0.0.md', '---\ntitle: First\n---\n![shot](shot.png)'), md('0.9.0.md', 'old'), png('shot.png')],
            }, RUNNING);

            const docs = await getAppDocs(host(), APP_HID);

            expect(docs.readme).toEqual({ name: 'Readme.md', title: 'Shipping', body: '# Shipping\n\n![logo](assets/logo.png)' });
            expect(docs.documentation?.pages.map((page) => [page.name, page.title])).toEqual([['index.md', 'Start'], ['guide/setup.md', 'Setup']]);
            expect(docs.release?.version).toBe('1.0.0');
            expect(docs.release?.title).toBe('First');
            expect(docs.images.map((image) => image.path)).toEqual(['readme/assets/logo.png', 'docs/images/a.png', 'release/shot.png']);
        });

        // The sweep pulls `:latest` before an update runs. Read by tag, the page would show the
        // docs of the waiting version while the old container still runs.
        it('reads the image the container runs, not what the tag points at now', async () => {
            await runningManaged();
            packageImage(runtime, {}, { 'README.md': [md('README.md', 'running')] }, RUNNING);
            packageImage(runtime, { version: '2.0.0' }, { 'README.md': [md('README.md', 'pulled, not running')] }, IMAGE);

            expect((await getAppDocs(host(), APP_HID)).readme?.body).toBe('running');
        });

        it('caches by image id', async () => {
            await runningManaged();
            packageImage(runtime, {}, { 'README.md': [md('README.md', 'Hello')] }, RUNNING);

            await getAppDocs(host(), APP_HID);
            const after = reads();
            const again = await getAppDocs(host(), APP_HID);

            expect(reads()).toBe(after);
            expect(again.readme?.body).toBe('Hello');
            expect([...docsCache.keys()]).toEqual([RUNNING]);
        });

        it('falls back to the tag in the record without a container, cached by the id the tag points at', async () => {
            app = { managed: true, image: IMAGE, host: 'shipping-svc', port: 6100, version: '1.0.0' };
            runtime.imageIds.set(IMAGE, RUNNING);
            packageImage(runtime, {}, { 'README.md': [md('README.md', 'by tag')] }, RUNNING);

            expect((await getAppDocs(host(), APP_HID)).readme?.body).toBe('by tag');
            const after = reads();
            await getAppDocs(host(), APP_HID);

            expect(reads()).toBe(after);
            expect([...docsCache.keys()]).toEqual([RUNNING]);
        });

        it('has no docs and no error without a container and without the image here', async () => {
            app = { managed: true, image: IMAGE, host: 'shipping-svc', port: 6100, version: '1.0.0' };

            expect(await getAppDocs(host(), APP_HID)).toEqual({ images: [] });
            expect(reads()).toBe(0);
        });

        it('shares one read between requests at the same time', async () => {
            await runningManaged();
            packageImage(runtime, {}, { 'README.md': [md('README.md', 'Hello')] }, RUNNING);

            const [first, second] = await Promise.all([getAppDocs(host(), APP_HID), getAppDocs(host(), APP_HID)]);
            const shared = reads();
            docsCache.clear();
            await getAppDocs(host(), APP_HID);

            expect(first).toBe(second);
            expect(reads()).toBe(shared * 2);
        });

        it('caches the failure of a broken package, but not a failure of the runtime', async () => {
            await runningManaged();
            packageImage(runtime, { readme: 'INFO.md' }, {}, RUNNING);

            await expect(getAppDocs(host(), APP_HID)).rejects.toThrow(/declares readme/);
            const after = reads();
            await expect(getAppDocs(host(), APP_HID)).rejects.toThrow(/declares readme/);
            expect(reads()).toBe(after);

            docsCache.clear();
            runtime.failingPaths.set(`${WORKDIR}/manifest.yml`, new AppError('runtimeError', 'daemon gone'));
            await expect(getAppDocs(host(), APP_HID)).rejects.toThrow('daemon gone');
            expect(docsCache.size).toBe(0);
        });

        it('has no documentation without docs/index.md, and no error', async () => {
            await runningManaged();
            packageImage(runtime, {}, { docs: [md('setup.md', '# Setup')] }, RUNNING);

            const docs = await getAppDocs(host(), APP_HID);

            expect(docs.documentation).toBeUndefined();
            expect(docs.readme).toBeUndefined();
        });

        // Without index.md the docs folder is not read at all, so nothing in it can fail the answer.
        it('does not read a docs folder without index.md', async () => {
            await runningManaged();
            packageImage(runtime, {}, {
                'README.md': [md('README.md', 'Hello')],
                docs: [md('setup.md', '# Setup')],
                releases: [md('1.0.0.md', 'Notes')],
            }, RUNNING);
            runtime.failingPaths.set(`${WORKDIR}/docs`, new AppError('badData', 'more than 8 MB'));

            const docs = await getAppDocs(host(), APP_HID);

            expect(docs.readme?.body).toBe('Hello');
            expect(docs.release?.body).toBe('Notes');
            expect(docs.documentation).toBeUndefined();
        });

        it('leaves out only the documentation when its folder breaks a read limit', async () => {
            await runningManaged();
            packageImage(runtime, {}, {
                'README.md': [md('README.md', 'Hello')],
                docs: [md('index.md', '# Start')],
                releases: [md('1.0.0.md', 'Notes')],
            }, RUNNING);
            runtime.failingPaths.set(`${WORKDIR}/docs`, new AppError('badData', 'more than 8 MB'));

            const docs = await getAppDocs(host(), APP_HID);

            expect(docs.readme?.body).toBe('Hello');
            expect(docs.release?.body).toBe('Notes');
            expect(docs.documentation).toBeUndefined();
        });

        it('reads only the pages of the docs folder, and its images one by one', async () => {
            await runningManaged();
            packageImage(runtime, {}, {
                docs: [md('index.md', '![a](a.png)'), png('a.png'), png('big-unreferenced.png')],
            }, RUNNING);
            const readFiles = jest.spyOn(runtime, 'readFiles');

            const docs = await getAppDocs(host(), APP_HID);

            const docsRead = readFiles.mock.calls.find((call) => call[1].includes(`${WORKDIR}/docs`));
            expect(docsRead?.[2]?.only?.('a.png')).toBe(false);
            expect(docsRead?.[2]?.only?.('guide/a.md')).toBe(true);
            expect(docs.images.map((image) => image.path)).toEqual(['docs/a.png']);
        });

        it('drops a readme image that breaks a read limit or is a folder, the other images stay', async () => {
            await runningManaged();
            packageImage(runtime, {}, {
                'README.md': [md('README.md', '![a](a.png) ![huge](huge.png) ![dir](dir.png)')],
                'a.png': [png('a.png')],
                'dir.png': [png('one.png'), png('two.png')],
            }, RUNNING);
            runtime.failingPaths.set(`${WORKDIR}/huge.png`, new AppError('badData', 'more than 8 MB'));

            const docs = await getAppDocs(host(), APP_HID);

            expect(docs.readme?.body).toContain('![a](a.png)');
            expect(docs.images.map((image) => image.path)).toEqual(['readme/a.png']);
        });

        it('fails for a declared docs folder or readme that is missing', async () => {
            await runningManaged();
            packageImage(runtime, { paths: { docs: 'handbook' } }, {}, RUNNING);
            await expect(getAppDocs(host(), APP_HID)).rejects.toBeInstanceOf(AppError);

            // The failure is cached by the image id, so start fresh for the second package.
            docsCache.clear();
            packageImage(runtime, { readme: 'INFO.md' }, {}, RUNNING);
            await expect(getAppDocs(host(), APP_HID)).rejects.toThrow(/declares readme/);
        });

        it('drops an image that is not what it says, the text stays', async () => {
            await runningManaged();
            packageImage(runtime, {}, { docs: [md('index.md', '![x](x.png)'), { name: 'x.png', content: Buffer.from('text').toString('base64'), encoding: 'base64' }] }, RUNNING);

            const docs = await getAppDocs(host(), APP_HID);

            expect(docs.documentation?.pages).toHaveLength(1);
            expect(docs.images).toEqual([]);
        });
    });

    describe('of an external app', () => {
        beforeEach(() => {
            app = { managed: false, host: '127.0.0.1', port: 6100, version: '1.0.0' };
        });

        const MANIFEST = { name: 'shipping-svc', label: 'Shipping', hid: APP_HID, bundle: 'Bundle.60225c7f7b6d3248e45a5f00', version: '1.0.0' };

        /** The app's answers by path; a path it does not know answers 404. */
        const answering = (answers: Record<string, unknown>) => jest.spyOn(Axios, 'get').mockImplementation(async (url: string) => {
            const path = new URL(url).pathname;
            if (path in answers) {
                return { data: answers[path] };
            }
            throw Object.assign(new Error('Request failed with status code 404'), { response: { status: 404 } });
        });

        it('asks the app on /install/docs and reads its release from /install', async () => {
            const spy = answering({
                '/install/docs': {
                    readme: { name: 'README.md', content: '# Shipping' },
                    pages: [{ name: 'index.md', content: '# Start\n\n![a](a.png)' }],
                    images: [{ path: 'docs/a.png', mimeType: 'image/png', content: PNG }, { path: 'docs/unused.png', mimeType: 'image/png', content: PNG }],
                },
                '/install': {
                    manifest: MANIFEST,
                    configurations: [],
                    permissions: [],
                    releases: [{ version: '1.0.0', notes: 'Notes ![s](s.png)' }],
                    releaseImages: [{ path: 's.png', mimeType: 'image/png', content: PNG }],
                },
            });

            const docs = await getAppDocs(host(), APP_HID);

            expect(docs.readme?.title).toBe('Shipping');
            expect(docs.documentation?.pages.map((page) => page.name)).toEqual(['index.md']);
            expect(docs.release?.body).toBe('Notes ![s](s.png)');
            expect(docs.images.map((image) => image.path)).toEqual(['docs/a.png', 'release/s.png']);
            // Bounded like every call into an app.
            for (const call of spy.mock.calls) {
                expect(call[1]).toEqual(expect.objectContaining({ timeout: 5000 }));
            }
        });

        it('counts a 404 of an older SDK as no docs', async () => {
            answering({ '/install': { manifest: MANIFEST, configurations: [], permissions: [] } });

            expect(await getAppDocs(host(), APP_HID)).toEqual({ images: [] });
        });

        it('counts an app that does not answer as no docs', async () => {
            jest.spyOn(Axios, 'get').mockRejectedValue(new Error('connect ECONNREFUSED'));

            expect(await getAppDocs(host(), APP_HID)).toEqual({ images: [] });
        });
    });
});
