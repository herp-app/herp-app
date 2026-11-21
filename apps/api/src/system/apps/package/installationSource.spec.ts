import { jest } from '@jest/globals';
import Axios from 'axios';
import { IMAGE, packageImage } from '../../../../test/appsHarness.js';
import FakeContainerRuntime from '../../../../test/FakeContainerRuntime.js';
import AppError from '../AppError.js';
import { readFromEndpoint, readFromImage } from './installationSource.js';

/**
 * @file Where the core gets an app's installation data from, as far as the ask to act as the user
 * goes: both sources keep `actAsUser: true` inside the consented payload, drop an explicit `false`
 * (so it hashes like a package that never mentions it), and refuse anything that is not a boolean.
 * The sidecars and volumes ride inside the payload too, only when there are some, and an endpoint
 * answer is held to the same sidecar rules as a manifest. The permissions ride along the same way:
 * a package that asks for none carries no key at all, so both sources hash to the same consent.
 */
describe('reading what an app would install', () => {

    afterEach(() => {
        jest.restoreAllMocks();
    });

    /** The app's own `/install` answer, as an external app sends it. */
    const answering = (extra: Record<string, unknown>) => jest.spyOn(Axios, 'get')
        .mockResolvedValue({ data: { configurations: [], permissions: [], ...extra } });

    describe('from an app answering on its endpoint', () => {
        it('keeps the ask to act as the user inside the payload', async () => {
            answering({ actAsUser: true });

            const { data } = await readFromEndpoint('127.0.0.1', 6100);

            expect(data.actAsUser).toBe(true);
        });

        it('drops an explicit false, so the payload is the one without the key', async () => {
            answering({ actAsUser: false });

            const { data } = await readFromEndpoint('127.0.0.1', 6100);

            expect(data).not.toHaveProperty('actAsUser');
            expect(data).toEqual({ configurations: [], permissions: [] });
        });

        it('carries nothing when the app does not ask', async () => {
            answering({});

            const { data } = await readFromEndpoint('127.0.0.1', 6100);

            expect(data).not.toHaveProperty('actAsUser');
        });

        it('keeps the ask for a public api inside the payload, and refuses a malformed one', async () => {
            answering({ publicApi: { prefix: 'shop' } });
            expect((await readFromEndpoint('127.0.0.1', 6100)).data.publicApi).toEqual({ prefix: 'shop' });

            answering({ publicApi: { prefix: 'api' } });
            const refused = await readFromEndpoint('127.0.0.1', 6100).then(() => undefined, (error: unknown) => error);
            expect((refused as AppError).status).toBe('badData');
        });

        it('keeps the sidecars inside the payload, and refuses a sidecar with privileges', async () => {
            const gotenberg = { name: 'gotenberg', label: 'Gotenberg', image: 'gotenberg/gotenberg:8.12.0', port: 3000 };
            answering({ sidecars: [gotenberg] });
            expect((await readFromEndpoint('127.0.0.1', 6100)).data.sidecars).toEqual([gotenberg]);

            answering({ sidecars: [{ ...gotenberg, privileged: true }] });
            const refused = await readFromEndpoint('127.0.0.1', 6100).then(() => undefined, (error: unknown) => error);
            expect((refused as AppError).status).toBe('badData');
            expect((refused as AppError).message).toContain('privileged');
        });

        it('refuses an ask that is not a boolean', async () => {
            answering({ actAsUser: 'true' });

            const refused = await readFromEndpoint('127.0.0.1', 6100).then(() => undefined, (error: unknown) => error);

            expect(refused).toBeInstanceOf(AppError);
            expect((refused as AppError).status).toBe('badData');
            expect((refused as AppError).message).toContain('actAsUser');
        });
    });

    // A managed app is read out of its image: without the key in the reassembled payload, the
    // grant would be lost for every app the core runs itself.
    describe('from an image', () => {
        it('keeps the manifest\'s ask to act as the user inside the payload', async () => {
            const runtime = new FakeContainerRuntime();
            packageImage(runtime, { actAsUser: true });

            const { data } = await readFromImage(runtime, IMAGE);

            expect(data.actAsUser).toBe(true);
        });

        it('carries nothing for a manifest that says false or nothing', async () => {
            const runtime = new FakeContainerRuntime();

            packageImage(runtime, { actAsUser: false });
            expect((await readFromImage(runtime, IMAGE)).data).not.toHaveProperty('actAsUser');

            packageImage(runtime);
            expect((await readFromImage(runtime, IMAGE)).data).not.toHaveProperty('actAsUser');
        });

        it('carries the sidecars and volumes only when the manifest has some', async () => {
            const runtime = new FakeContainerRuntime();
            const gotenberg = { name: 'gotenberg', label: 'Gotenberg', image: 'gotenberg/gotenberg:8.12.0' };

            packageImage(runtime, { volumes: [{ name: 'cache' }], sidecars: [gotenberg] });
            const { data } = await readFromImage(runtime, IMAGE);
            expect(data.sidecars).toEqual([gotenberg]);
            expect(data.volumes).toEqual([{ name: 'cache' }]);

            packageImage(runtime);
            const plain = (await readFromImage(runtime, IMAGE)).data;
            expect(plain).not.toHaveProperty('sidecars');
            expect(plain).not.toHaveProperty('volumes');
        });

        // The two sources have to agree key for key, or the consent an app recorded in one
        // environment is worthless in the next: an install over the endpoint and a reconcile out
        // of the image hash the same package to two digests, and the update refuses itself.
        it('carries the permissions only when the manifest asks for some, like the endpoint answer', async () => {
            const runtime = new FakeContainerRuntime();
            const permission = { label: 'Shipments', type: 'allow', schema: 'Content__shipping', actions: ['read'] };

            packageImage(runtime, { permissions: [permission] });
            expect((await readFromImage(runtime, IMAGE)).data.permissions).toEqual([permission]);

            packageImage(runtime);
            const fromImage = (await readFromImage(runtime, IMAGE)).data;
            expect(fromImage).not.toHaveProperty('permissions');

            // What the SDK sends for an app that ships no permissions: every other area is an
            // array, this one key is simply absent.
            jest.spyOn(Axios, 'get').mockResolvedValue({ data: { configurations: [], migrations: [], releases: [] } });
            const fromEndpoint = (await readFromEndpoint('127.0.0.1', 6100)).data;

            expect(fromImage).toEqual(fromEndpoint);
        });
    });
});
