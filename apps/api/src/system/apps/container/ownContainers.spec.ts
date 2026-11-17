import { jest } from '@jest/globals';
import nconf from 'nconf';
import FakeContainerRuntime from '../../../../test/FakeContainerRuntime.js';
import SystemLogMessageService from '../../systemLogMessages/SystemLogMessageService.js';
import { INSTANCE_LABEL } from './containerNames.js';
import { inspectOwnContainerByName, removeOwnContainerByName } from './ownContainers.js';

/**
 * @file Tests the removal and the lookup of a container by its name. Without a namespace whatever
 * holds the name is removed, as before. With `containerRuntime.namespace` only a container with the
 * label of this instance is removed or found. One of another herp instance, or one somebody made by
 * hand, stays and is reported in the system log.
 */

describe('own containers by name', () => {
    let runtime: FakeContainerRuntime;

    beforeEach(() => {
        runtime = new FakeContainerRuntime();
    });

    afterEach(() => {
        nconf.set('containerRuntime', undefined);
        jest.restoreAllMocks();
    });

    const run = (name: string, labels?: Record<string, string>) =>
        runtime.run({ image: 'ghcr.io/acme/shipping:1.0.0', name, ...(labels ? { labels } : {}) });

    describe('without a namespace', () => {
        beforeEach(() => {
            nconf.set('containerRuntime', { provider: 'docker' });
        });

        it('removes whatever holds the name', async () => {
            const { containerId } = await run('shipping');
            const labelled = await run('billing', { [INSTANCE_LABEL]: 'other' });

            await removeOwnContainerByName(runtime, 'shipping');
            await removeOwnContainerByName(runtime, 'billing');

            expect(runtime.getContainer(containerId)).toBeUndefined();
            expect(runtime.getContainer(labelled.containerId)).toBeUndefined();
        });

        // The plain remove of before: it fails when nothing holds the name, and the callers ignore that.
        it('fails like the remove of the runtime when no container holds the name', async () => {
            await expect(removeOwnContainerByName(runtime, 'shipping')).rejects.toThrow('No such container');
        });

        it('finds whatever holds the name', async () => {
            const { containerId } = await run('shipping');

            expect((await inspectOwnContainerByName(runtime, 'shipping'))?.containerId).toBe(containerId);
        });
    });

    describe('with a namespace', () => {
        beforeEach(() => {
            nconf.set('containerRuntime', { provider: 'docker', namespace: 'acme' });
        });

        it('removes a container that carries the label of this instance', async () => {
            const { containerId } = await run('acme-shipping', { [INSTANCE_LABEL]: 'acme' });

            await removeOwnContainerByName(runtime, 'acme-shipping');

            expect(runtime.getContainer(containerId)).toBeUndefined();
        });

        it.each([
            ['no label', undefined],
            ['the label of another instance', { [INSTANCE_LABEL]: 'acme-b' }],
        ])('leaves a container with %s and says so', async (_case, labels) => {
            const { containerId } = await run('acme-shipping', labels);
            const log = jest.spyOn(SystemLogMessageService.getInstance(), 'log').mockImplementation(
                () => ({}) as ReturnType<SystemLogMessageService['log']>,
            );

            await expect(removeOwnContainerByName(runtime, 'acme-shipping')).resolves.toBeUndefined();

            expect(runtime.getContainer(containerId)).toBeDefined();
            expect(runtime.calls.filter((call) => call.op === 'remove')).toEqual([]);
            expect(log).toHaveBeenCalledTimes(1);
            expect(log.mock.calls[0][0]).toMatchObject({ variant: 'warning', source: 'server' });
            expect(log.mock.calls[0][0].message).toContain('acme-shipping');
        });

        it('does nothing when no container holds the name', async () => {
            await expect(removeOwnContainerByName(runtime, 'acme-shipping')).resolves.toBeUndefined();

            expect(runtime.calls.filter((call) => call.op === 'remove')).toEqual([]);
        });

        it('finds only a container with the label of this instance', async () => {
            const own = await run('acme-shipping', { [INSTANCE_LABEL]: 'acme' });
            await run('acme-billing', { [INSTANCE_LABEL]: 'other' });
            await run('acme-plain');

            expect((await inspectOwnContainerByName(runtime, 'acme-shipping'))?.containerId).toBe(own.containerId);
            expect(await inspectOwnContainerByName(runtime, 'acme-billing')).toBeUndefined();
            expect(await inspectOwnContainerByName(runtime, 'acme-plain')).toBeUndefined();
            expect(await inspectOwnContainerByName(runtime, 'acme-missing')).toBeUndefined();
        });
    });
});
