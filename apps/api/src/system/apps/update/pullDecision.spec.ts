import type { RemoteDigest } from '../runtime/ContainerRuntime.js';
import FakeContainerRuntime from '../../../../test/FakeContainerRuntime.js';
import NoneContainerRuntime from '../runtime/NoneContainerRuntime.js';
import { decidePull } from './pullDecision.js';

/**
 * @file Tests the decision of the update sweep whether it pulls one image.
 */

const DIGEST_A = `sha256:${'a'.repeat(64)}`;
const DIGEST_B = `sha256:${'b'.repeat(64)}`;

/**
 * Whether the sweep pulls one image: skip only when the registry said something a pull would run
 * into as well, or when nothing moved — pull whenever the registry could not be asked.
 */
describe('decidePull', () => {

    let runtime: FakeContainerRuntime;
    beforeEach(() => {
        runtime = new FakeContainerRuntime();
    });

    describe('a tag that did not move', () => {
        // RepoDigests come back in Docker's familiar form — the comparison has to read them the
        // same way the reference is read.
        it.each<[string, string]>([
            ['nginx:latest', `nginx@${DIGEST_A}`],
            ['acme/x:1', `acme/x@${DIGEST_A}`],
        ])('is not pulled when this host holds the digest of %s', async (image, held) => {
            runtime.registry.set(image, { kind: 'found', digest: DIGEST_A });
            runtime.repoDigests.set(image, [held]);

            expect(await decidePull(runtime, image)).toEqual({ pull: false, registry: 'docker.io' });
        });

        // The same bytes under another repository say nothing about where THIS tag points.
        it('is pulled when the digest is held only under another repository', async () => {
            runtime.registry.set('nginx:latest', { kind: 'found', digest: DIGEST_A });
            runtime.repoDigests.set('nginx:latest', [`registry.example.com/mirror/nginx@${DIGEST_A}`]);

            expect(await decidePull(runtime, 'nginx:latest')).toEqual({ pull: true, registry: 'docker.io' });
        });

        it('is quiet even when the registry grants no further pulls', async () => {
            runtime.registry.set('nginx:latest', { kind: 'found', digest: DIGEST_A, remaining: 0 });
            runtime.repoDigests.set('nginx:latest', [`nginx@${DIGEST_A}`]);

            expect(await decidePull(runtime, 'nginx:latest')).toEqual({ pull: false, registry: 'docker.io' });
        });
    });

    describe('a tag that moved', () => {
        it('is pulled', async () => {
            runtime.registry.set('ghcr.io/acme/shipping:1.0.0', { kind: 'found', digest: DIGEST_B });
            runtime.repoDigests.set('ghcr.io/acme/shipping:1.0.0', [`ghcr.io/acme/shipping@${DIGEST_A}`]);

            expect(await decidePull(runtime, 'ghcr.io/acme/shipping:1.0.0')).toEqual({ pull: true, registry: 'ghcr.io' });
        });

        it('is pulled when the image is not on this host at all', async () => {
            runtime.registry.set('ghcr.io/acme/shipping:1.0.0', { kind: 'found', digest: DIGEST_A });

            expect(await decidePull(runtime, 'ghcr.io/acme/shipping:1.0.0')).toEqual({ pull: true, registry: 'ghcr.io' });
        });

        // A pull now would be refused anyway — and would count.
        it('waits when the registry grants this host no further pulls', async () => {
            runtime.registry.set('nginx:latest', { kind: 'found', digest: DIGEST_B, remaining: 0 });
            runtime.repoDigests.set('nginx:latest', [`nginx@${DIGEST_A}`]);

            expect(await decidePull(runtime, 'nginx:latest')).toMatchObject({
                pull: false,
                registry: 'docker.io',
                note: { key: 'rateLimited', scope: 'registry', variant: 'warning' },
            });
        });
    });

    describe('a registry that cannot be asked', () => {
        it('falls back to the pull, with a note about the registry', async () => {
            runtime.registry.set('ghcr.io/acme/shipping:1.0.0', { kind: 'unknown', reason: 'getaddrinfo ENOTFOUND ghcr.io' });

            const decision = await decidePull(runtime, 'ghcr.io/acme/shipping:1.0.0');

            expect(decision).toMatchObject({ pull: true, registry: 'ghcr.io', note: { key: 'unknown', scope: 'registry', variant: 'warning' } });
            expect(decision.note?.message).toContain('ENOTFOUND');
        });

        it('counts a runtime that cannot ask as a registry that cannot be asked', async () => {
            const decision = await decidePull(new NoneContainerRuntime(), 'ghcr.io/acme/shipping:1.0.0');

            expect(decision).toMatchObject({ pull: true, registry: 'ghcr.io', note: { key: 'unknown', scope: 'registry' } });
        });

        // The compiler holds every runtime to the known answers; this is the net below it.
        it('pulls on an answer it does not read', async () => {
            runtime.registry.set('ghcr.io/acme/shipping:1.0.0', { kind: 'teapot' } as unknown as RemoteDigest);

            const decision = await decidePull(runtime, 'ghcr.io/acme/shipping:1.0.0');

            expect(decision).toMatchObject({ pull: true, registry: 'ghcr.io', note: { key: 'unknown', scope: 'registry' } });
            expect(decision.note?.message).toContain('teapot');
        });
    });

    describe('a registry that answered no', () => {
        it('is not asked to pull an image it no longer has', async () => {
            runtime.registry.set('ghcr.io/acme/shipping:1.0.0', { kind: 'notFound' });

            expect(await decidePull(runtime, 'ghcr.io/acme/shipping:1.0.0')).toMatchObject({
                pull: false,
                registry: 'ghcr.io',
                note: { key: 'notFound', scope: 'image', variant: 'warning' },
            });
        });

        it('is not asked to pull an image it refuses to describe', async () => {
            runtime.registry.set('ghcr.io/acme/shipping:1.0.0', { kind: 'denied', status: 403 });

            const decision = await decidePull(runtime, 'ghcr.io/acme/shipping:1.0.0');

            expect(decision).toMatchObject({ pull: false, registry: 'ghcr.io', note: { key: 'denied', scope: 'image' } });
            expect(decision.note?.message).toContain('HTTP 403');
        });

        it('is not asked to pull while it is rate-limiting', async () => {
            runtime.registry.set('nginx:latest', { kind: 'rateLimited' });

            expect(await decidePull(runtime, 'nginx:latest')).toMatchObject({
                pull: false,
                registry: 'docker.io',
                note: { key: 'rateLimited', scope: 'registry' },
            });
        });
    });

    describe('references the registry is not asked about', () => {
        // A digest never moves — only a missing copy is worth a pull.
        it('never asks about a digest-pinned image, and pulls it only when it is missing', async () => {
            const pinned = `ghcr.io/acme/shipping@${DIGEST_A}`;

            expect(await decidePull(runtime, pinned)).toEqual({ pull: true });

            runtime.repoDigests.set(pinned, [pinned]);
            expect(await decidePull(runtime, pinned)).toEqual({ pull: false });

            expect(runtime.digestChecks).toEqual([]);
        });

        it('leaves a reference it cannot read to the daemon', async () => {
            expect(await decidePull(runtime, 'Not A Reference')).toEqual({ pull: true });
            expect(runtime.digestChecks).toEqual([]);
        });
    });
});
