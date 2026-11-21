import nconf from 'nconf';
import {
    CANDIDATE_SUFFIX, INSTANCE_LABEL, appCandidateContainerName, appContainerName, appNetworkName, appVolumeName,
    candidateName, dockerName, instanceLabels, isCandidateName, isOwnContainer, sidecarContainerName, sidecarContainerNames,
    withoutCandidateSuffix,
} from './containerNames.js';

/**
 * @file Tests the names of update candidates: how a candidate name is built, how it is recognised
 * and how the suffix is taken off again. And the names on the docker host: without a namespace they
 * are the names of before, with `containerRuntime.namespace` every one of them gets its prefix, and
 * the label of the instance tells the own containers from the others.
 */

describe('candidate names', () => {
    it('builds the candidate name from the container name', () => {
        expect(candidateName('shipping')).toBe(`shipping${CANDIDATE_SUFFIX}`);
    });

    it('recognises a candidate name by its suffix', () => {
        expect(isCandidateName('shipping-next')).toBe(true);
        expect(isCandidateName('shipping')).toBe(false);
        expect(isCandidateName('next-shipping')).toBe(false);
    });

    it('takes the suffix off the end only', () => {
        expect(withoutCandidateSuffix('shipping-next')).toBe('shipping');
        expect(withoutCandidateSuffix('shipping')).toBe('shipping');
        expect(withoutCandidateSuffix('my-next-app')).toBe('my-next-app');
    });
});

describe('names on the docker host', () => {
    afterEach(() => {
        nconf.set('containerRuntime', undefined);
    });

    const SIDECARS = [{ name: 'gotenberg' }, { name: 'samba' }];

    // herp-live runs without a namespace. Its containers must keep their names.
    it('keeps the names of before without a namespace', () => {
        nconf.set('containerRuntime', { provider: 'docker' });

        expect(dockerName('shipping')).toBe('shipping');
        expect(appContainerName('shipping')).toBe('shipping');
        expect(appCandidateContainerName('shipping')).toBe('shipping-next');
        expect(sidecarContainerName('shipping', 'gotenberg')).toBe('shipping-gotenberg');
        expect(sidecarContainerName('shipping', 'gotenberg', true)).toBe('shipping-gotenberg-next');
        expect(sidecarContainerNames('shipping', SIDECARS)).toEqual([
            'shipping-gotenberg', 'shipping-gotenberg-next', 'shipping-samba', 'shipping-samba-next',
        ]);
        expect(appNetworkName('shipping')).toBe('herp-app-shipping');
        expect(appVolumeName('shipping', 'share')).toBe('herp-app-shipping-share');
    });

    it('puts the namespace in front of every name', () => {
        nconf.set('containerRuntime', { provider: 'docker', namespace: 'acme' });

        expect(dockerName('shipping')).toBe('acme-shipping');
        expect(appContainerName('shipping')).toBe('acme-shipping');
        expect(appCandidateContainerName('shipping')).toBe('acme-shipping-next');
        expect(sidecarContainerName('shipping', 'gotenberg')).toBe('acme-shipping-gotenberg');
        expect(sidecarContainerName('shipping', 'gotenberg', true)).toBe('acme-shipping-gotenberg-next');
        expect(sidecarContainerNames('shipping', SIDECARS)).toEqual([
            'acme-shipping-gotenberg', 'acme-shipping-gotenberg-next', 'acme-shipping-samba', 'acme-shipping-samba-next',
        ]);
        expect(appNetworkName('shipping')).toBe('acme-herp-app-shipping');
        expect(appVolumeName('shipping', 'share')).toBe('acme-herp-app-shipping-share');
    });

    // The candidate helpers work on the name inside the instance. They never add the prefix.
    it('leaves the candidate helpers without the prefix', () => {
        nconf.set('containerRuntime', { provider: 'docker', namespace: 'acme' });

        expect(candidateName('shipping')).toBe('shipping-next');
        expect(withoutCandidateSuffix('shipping-next')).toBe('shipping');
    });

    it('labels what the core creates only when a namespace is set', () => {
        nconf.set('containerRuntime', { provider: 'docker' });
        expect(instanceLabels()).toEqual({});

        nconf.set('containerRuntime', { provider: 'docker', namespace: 'acme' });
        expect(instanceLabels()).toEqual({ [INSTANCE_LABEL]: 'acme' });
        expect(INSTANCE_LABEL).toBe('herp.instance');
    });

    it('takes every container as its own without a namespace', () => {
        nconf.set('containerRuntime', { provider: 'docker' });

        expect(isOwnContainer({})).toBe(true);
        expect(isOwnContainer({ labels: { [INSTANCE_LABEL]: 'other' } })).toBe(true);
    });

    it('takes only a container with the label of this instance as its own with a namespace', () => {
        nconf.set('containerRuntime', { provider: 'docker', namespace: 'acme' });

        expect(isOwnContainer({ labels: { [INSTANCE_LABEL]: 'acme' } })).toBe(true);
        expect(isOwnContainer({ labels: { [INSTANCE_LABEL]: 'acme-b' } })).toBe(false);
        expect(isOwnContainer({ labels: { 'herp.app': 'App.1' } })).toBe(false);
        expect(isOwnContainer({})).toBe(false);
    });
});
