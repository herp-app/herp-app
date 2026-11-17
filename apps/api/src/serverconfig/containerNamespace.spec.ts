import nconf from 'nconf';
import { getContainerNamespace, getContainerRuntimeConfig } from './index.js';

/**
 * @file Tests for reading `containerRuntime.namespace`: no value means no namespace, a valid value is
 * taken as it is, and anything that is not safe in a docker name is refused with a clear message
 * instead of being ignored. An ignored namespace would let this instance touch containers without
 * the prefix.
 */

describe('containerRuntime.namespace', () => {
    afterEach(() => {
        nconf.set('containerRuntime', undefined);
    });

    it.each([
        ['no containerRuntime block at all', undefined],
        ['a block without the key', { provider: 'docker' }],
        ['an empty value', { namespace: '' }],
        ['null', { namespace: null }],
    ])('has no namespace with %s', (_case, config) => {
        nconf.set('containerRuntime', config);

        expect(getContainerNamespace()).toBe('');
        expect(getContainerRuntimeConfig().namespace).toBeUndefined();
    });

    it.each(['acme', 'a', 'herp-a', 'customer-42', '7', 'a'.repeat(24)])('takes "%s" as it is', (namespace) => {
        nconf.set('containerRuntime', { provider: 'docker', namespace });

        expect(getContainerNamespace()).toBe(namespace);
        expect(getContainerRuntimeConfig().namespace).toBe(namespace);
    });

    // A number can come from a json file or from a parsed env value.
    it('reads a number as its digits', () => {
        nconf.set('containerRuntime', { namespace: 42 });

        expect(getContainerNamespace()).toBe('42');
    });

    it.each([
        ['upper case', 'Acme'],
        ['an underscore', 'a_b'],
        ['a dot', 'a.b'],
        ['a space', 'a b'],
        ['a slash', 'a/b'],
        ['a leading hyphen', '-acme'],
        ['a trailing hyphen', 'acme-'],
        ['blanks around it', ' acme '],
        ['more than 24 characters', 'a'.repeat(25)],
        ['a boolean', true],
        ['an object', { name: 'acme' }],
    ])('refuses %s', (_case, namespace) => {
        nconf.set('containerRuntime', { provider: 'docker', namespace });

        expect(() => getContainerNamespace()).toThrow('containerRuntime.namespace');
        // Every reader of the block fails, so no flow runs without the prefix by accident.
        expect(() => getContainerRuntimeConfig()).toThrow('containerRuntime.namespace');
    });

    it('keeps the other keys and the defaults of the block', () => {
        nconf.set('containerRuntime', { provider: 'docker', namespace: 'acme', network: 'acme-apps' });

        expect(getContainerRuntimeConfig()).toMatchObject({
            provider: 'docker', namespace: 'acme', network: 'acme-apps', socketPath: '/var/run/docker.sock', appDataPath: 'data/apps',
        });
    });
});
