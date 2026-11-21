import type Docker from 'dockerode';
import { deriveCreateOptions, deriveNetworkAttachments } from './containerClone.js';

/**
 * @file Tests how the options of a new container are taken from an inspected one: what is copied,
 * what is left out, which labels it gets, and how its networks are attached again.
 */

/** A multi-network inspect answer: the core's real shape — DB net + app-proxy net (herp-api). */
const multiNetworkInspect = (): Docker.ContainerInspectInfo => ({
    Id: 'abcdef123456abcdef123456',
    Name: '/herp-app',
    Config: { Env: [] },
    HostConfig: { NetworkMode: 'herp_internal' },
    NetworkSettings: {
        Networks: {
            herp_internal: { Aliases: ['app', 'abcdef123456'] },
            herp_apps: { Aliases: ['herp-api', 'app', 'abcdef123456'] },
            bridge: { Aliases: [] },
        },
    },
} as unknown as Docker.ContainerInspectInfo);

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

    // The candidate and the updater of a core update carry the label of the herp instance
    // (containerRuntime.namespace). The compose labels of the source still stay with the source.
    it('a sibling carries the labels it is given, and none of the source', () => {
        const options = deriveCreateOptions(inspectInfo(), {
            image: 'herpapp/herp-app:latest',
            name: 'acme-herp-core-next',
            labels: { 'herp.instance': 'acme' },
        });

        expect(options.Labels).toEqual({ 'herp.instance': 'acme' });
    });

    it('a sibling with an empty set of labels gets no labels at all', () => {
        const options = deriveCreateOptions(inspectInfo(), { image: 'img', name: 'herp-core-next', labels: {} });

        expect(options.Labels).toBeUndefined();
    });

    it('labels that are given go on top of the labels an identity-assuming clone takes over', () => {
        const options = deriveCreateOptions(inspectInfo(), {
            image: 'img', name: 'herp-app', assumeIdentity: true, labels: { 'herp.instance': 'acme' },
        });

        expect(options.Labels).toEqual({
            'com.docker.compose.project': 'herp', 'com.docker.compose.service': 'app', 'herp.instance': 'acme',
        });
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
            command: ['node', 'build/updater.js'],
            binds: ['/var/run/docker.sock:/var/run/docker.sock'],
        });

        expect(options.Cmd).toEqual(['node', 'build/updater.js']);
        expect(options.HostConfig?.Binds).toEqual([
            '/srv/herp/configurations:/usr/src/configurations',
            '/var/run/docker.sock:/var/run/docker.sock',
        ]);

        // No override → no Cmd key at all: the NEW image's own CMD must apply, not the old
        // container's effective one (which would pin a dropped start command forever).
        const noCommand = deriveCreateOptions(inspectInfo(), { image: 'img', name: 'x' });
        expect(noCommand.Cmd).toBeUndefined();
    });

    it('an extra bind the source already carries is not added twice', () => {
        // The core mounts the docker socket itself, so the updater derived from it inherits one
        // and asks for another — docker answers a second spec for the same container path with
        // "Duplicate mount point" and refuses to create the container at all.
        const source = inspectInfo({
            HostConfig: {
                NetworkMode: 'herp',
                Binds: ['/srv/herp/configurations:/usr/src/configurations', '/var/run/docker.sock:/var/run/docker.sock'],
            },
        });

        const options = deriveCreateOptions(source, {
            image: 'img',
            name: 'herp-updater',
            binds: ['/var/run/docker.sock:/var/run/docker.sock'],
        });

        expect(options.HostConfig?.Binds).toEqual([
            '/srv/herp/configurations:/usr/src/configurations',
            '/var/run/docker.sock:/var/run/docker.sock',
        ]);
    });

    it('an extra bind replaces an inherited one for the same mount point', () => {
        const source = inspectInfo({
            HostConfig: { NetworkMode: 'herp', Binds: ['/host/old:/data'] },
        });

        const options = deriveCreateOptions(source, { image: 'img', name: 'clone', binds: ['/host/new:/data'] });

        expect(options.HostConfig?.Binds).toEqual(['/host/new:/data']);
    });

    it('a bind whose mount point a copied Mount already covers is dropped', () => {
        const source = inspectInfo({
            HostConfig: {
                NetworkMode: 'herp',
                Binds: ['/host/data:/usr/src/app/data'],
                Mounts: [{ Type: 'bind', Source: '/host/data', Target: '/usr/src/app/data' }],
            },
        });

        const options = deriveCreateOptions(source, { image: 'img', name: 'clone' });

        expect(options.HostConfig?.Binds).toEqual([]);
        expect(options.HostConfig?.Mounts).toHaveLength(1);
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

describe('deriveNetworkAttachments', () => {
    it('lists every user network (never bridge/host/none) so the clone reaches DB and report alias', () => {
        const attachments = deriveNetworkAttachments(multiNetworkInspect(), { image: 'img', name: 'herp-core-next' });
        expect(attachments.map((a) => a.network)).toEqual(['herp_internal', 'herp_apps']);
    });

    it('a sibling carries only its own name on each network — never the source aliases like herp-api', () => {
        const attachments = deriveNetworkAttachments(multiNetworkInspect(), { image: 'img', name: 'herp-core-next' });
        for (const attachment of attachments) {
            expect(attachment.aliases).toEqual(['herp-core-next']);
        }
    });

    it('an identity-assuming replacement carries the source aliases per network (minus the short id)', () => {
        const attachments = deriveNetworkAttachments(multiNetworkInspect(), {
            image: 'img',
            name: 'herp-app',
            assumeIdentity: true,
        });
        const apps = attachments.find((a) => a.network === 'herp_apps');
        expect(apps?.aliases).toContain('herp-api');
        expect(apps?.aliases).toContain('herp-app');
        expect(apps?.aliases).not.toContain('abcdef123456');
    });
});
