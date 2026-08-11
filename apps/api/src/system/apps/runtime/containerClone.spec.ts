import type Docker from 'dockerode';
import { deriveCreateOptions } from './containerClone.js';

/** A minimal inspect answer shaped like docker's — only what deriveCreateOptions reads. */
const inspectInfo = (overrides?: Record<string, unknown>): Docker.ContainerInspectInfo => ({
    Id: 'abcdef123456abcdef123456',
    Name: '/herp-app',
    Config: {
        Env: ['NODE_ENV=production', 'database__main=mongodb://mongo/herp'],
        Labels: { 'com.docker.compose.project': 'herp', 'com.docker.compose.service': 'app' },
        ExposedPorts: { '5050/tcp': {} },
    },
    HostConfig: {
        NetworkMode: 'herp',
        Binds: ['/srv/herp/configurations:/usr/src/configurations'],
        PortBindings: { '5050/tcp': [{ HostPort: '5050' }] },
        RestartPolicy: { Name: 'unless-stopped', MaximumRetryCount: 0 },
    },
    NetworkSettings: {
        Networks: {
            herp: { Aliases: ['app', 'abcdef123456'] },
        },
    },
    ...overrides,
} as unknown as Docker.ContainerInspectInfo);

describe('deriveCreateOptions', () => {
    it('a sibling (candidate/updater) keeps env, mounts and network — but never the identity', () => {
        const options = deriveCreateOptions(inspectInfo(), {
            image: 'herpapp/herp-app:latest',
            name: 'herp-core-next',
            env: { HERP_BOOT_MODE: 'update-candidate', NODE_ENV: 'production' },
            restartPolicy: 'no',
        });

        expect(options.Image).toBe('herpapp/herp-app:latest');
        expect(options.name).toBe('herp-core-next');
        expect(options.Env).toContain('database__main=mongodb://mongo/herp');
        expect(options.Env).toContain('HERP_BOOT_MODE=update-candidate');
        expect(options.HostConfig?.Binds).toEqual(['/srv/herp/configurations:/usr/src/configurations']);
        expect(options.HostConfig?.NetworkMode).toBe('herp');
        expect(options.HostConfig?.RestartPolicy).toEqual({ Name: 'no' });
        // Identity stays with the source: no labels, no ports, no stolen aliases.
        expect(options.Labels).toBeUndefined();
        expect(options.ExposedPorts).toBeUndefined();
        expect(options.HostConfig?.PortBindings).toBeUndefined();
        expect(options.NetworkingConfig?.EndpointsConfig?.herp?.Aliases).toEqual(['herp-core-next']);
    });

    it('an override wins over the source env entry with the same key', () => {
        const options = deriveCreateOptions(inspectInfo(), {
            image: 'img',
            name: 'clone',
            env: { NODE_ENV: 'candidate' },
        });
        expect(options.Env).toContain('NODE_ENV=candidate');
        expect(options.Env?.filter((entry) => entry.startsWith('NODE_ENV='))).toHaveLength(1);
    });

    it('assumeIdentity carries labels, ports and aliases — the compose association survives the swap', () => {
        const options = deriveCreateOptions(inspectInfo(), {
            image: 'herpapp/herp-app:latest',
            name: 'herp-app',
            assumeIdentity: true,
            restartPolicy: 'unless-stopped',
        });

        expect(options.Labels).toEqual({ 'com.docker.compose.project': 'herp', 'com.docker.compose.service': 'app' });
        expect(options.ExposedPorts).toEqual({ '5050/tcp': {} });
        expect(options.HostConfig?.PortBindings).toEqual({ '5050/tcp': [{ HostPort: '5050' }] });
        // The source's aliases minus docker's auto short-id alias, plus the own name (deduped).
        expect(options.NetworkingConfig?.EndpointsConfig?.herp?.Aliases).toEqual(['app', 'herp-app']);
        expect(options.HostConfig?.RestartPolicy).toEqual({ Name: 'unless-stopped' });
    });

    it('extra binds are appended, a command override replaces the image default', () => {
        const options = deriveCreateOptions(inspectInfo(), {
            image: 'img',
            name: 'herp-updater',
            command: ['node', 'updater.js'],
            binds: ['/var/run/docker.sock:/var/run/docker.sock'],
        });

        expect(options.Cmd).toEqual(['node', 'updater.js']);
        expect(options.HostConfig?.Binds).toEqual([
            '/srv/herp/configurations:/usr/src/configurations',
            '/var/run/docker.sock:/var/run/docker.sock',
        ]);

        // No override → no Cmd key at all: the NEW image's own CMD must apply, not the old
        // container's effective one (which would pin a dropped start command forever).
        const noCommand = deriveCreateOptions(inspectInfo(), { image: 'img', name: 'x' });
        expect(noCommand.Cmd).toBeUndefined();
    });

    it('a default-network container gets no aliases — there is no named network to put them on', () => {
        const options = deriveCreateOptions(
            inspectInfo({ HostConfig: { NetworkMode: 'bridge' }, NetworkSettings: { Networks: {} } }),
            { image: 'img', name: 'clone' },
        );
        expect(options.NetworkingConfig).toBeUndefined();
        expect(options.HostConfig?.NetworkMode).toBe('bridge');
    });
});
