import * as Path from 'path';
import nconf from 'nconf';
import { getCloudConfig } from './index.js';

describe('getCloudConfig', () => {
    afterEach(() => {
        nconf.set('cloud', undefined);
    });

    const enabledFor = (value: unknown): { enabled: boolean; warnings: Array<string> } => {
        nconf.set('cloud', { enabled: value });
        const { enabled, warnings } = getCloudConfig();
        return { enabled, warnings };
    };

    it('is on with the key outside data/ and a 90-day audit when nothing is configured', () => {
        nconf.set('cloud', undefined);
        expect(getCloudConfig()).toEqual({
            enabled: true,
            keyPath: Path.resolve('keys/cloud/instance.pem'),
            dataPath: Path.resolve('data/cloud'),
            auditRetentionDays: 90,
            warnings: [],
        });
    });

    it('is read at call time', () => {
        nconf.set('cloud', { enabled: 'off' });
        expect(getCloudConfig().enabled).toBe(false);
        nconf.set('cloud', { enabled: 'on' });
        expect(getCloudConfig().enabled).toBe(true);
    });

    it('reads every spelling of off as off, without a warning', () => {
        for (const value of [false, 'false', '0', 0, 'OFF', 'off', ' no ', 'False\n']) {
            expect([value, enabledFor(value)]).toEqual([value, { enabled: false, warnings: [] }]);
        }
    });

    it('reads every spelling of on as on', () => {
        for (const value of [true, 'true', 'TRUE', '1', 1, 'on', ' Yes ']) {
            expect([value, enabledFor(value)]).toEqual([value, { enabled: true, warnings: [] }]);
        }
    });

    it('reads anything else as off, and warns naming the value', () => {
        for (const value of ['disabled', 'nein', '', 'true-ish', 2, null]) {
            const { enabled, warnings } = enabledFor(value);
            expect([value, enabled]).toEqual([value, false]);
            expect(warnings).toEqual([expect.stringContaining(`cloud.enabled is ${JSON.stringify(value)}`)]);
        }
    });

    it('reads a bare value as the switch', () => {
        nconf.set('cloud', false);
        expect(getCloudConfig().enabled).toBe(false);
        nconf.set('cloud', 'off');
        expect(getCloudConfig().enabled).toBe(false);
        nconf.set('cloud', 'yes');
        expect(getCloudConfig().enabled).toBe(true);
    });

    it('resolves the paths against the working directory', () => {
        nconf.set('cloud', { keyPath: ' /run/herp/cloud.pem ', dataPath: 'var/cloud' });
        const settings = getCloudConfig();
        expect(settings.keyPath).toBe('/run/herp/cloud.pem');
        expect(settings.dataPath).toBe(Path.resolve('var/cloud'));
        expect(settings.warnings).toEqual([]);
    });

    it('warns about a key inside the backed-up data', () => {
        nconf.set('cloud', { keyPath: 'data/cloud/instance.pem' });
        expect(getCloudConfig().warnings).toEqual([expect.stringContaining('lies in the backed-up data folder')]);
        nconf.set('cloud', { keyPath: '/srv/cloud/instance.pem', dataPath: '/srv/cloud' });
        expect(getCloudConfig().warnings).toEqual([expect.stringContaining('lies in the backed-up data folder')]);
        nconf.set('cloud', { keyPath: 'database/instance.pem' });
        expect(getCloudConfig().warnings).toEqual([]);
    });

    it('falls back to the default for a path that is none', () => {
        nconf.set('cloud', { keyPath: '  ', dataPath: 42 });
        const settings = getCloudConfig();
        expect(settings.keyPath).toBe(Path.resolve('keys/cloud/instance.pem'));
        expect(settings.dataPath).toBe(Path.resolve('data/cloud'));
        expect(settings.warnings).toHaveLength(2);
    });

    it('reads the audit retention as whole days from 1', () => {
        nconf.set('cloud', { auditRetentionDays: '30' });
        expect(getCloudConfig().auditRetentionDays).toBe(30);
        for (const value of [0, -1, 1.5, 'abc', '', true]) {
            nconf.set('cloud', { auditRetentionDays: value });
            const settings = getCloudConfig();
            expect([value, settings.auditRetentionDays]).toEqual([value, 90]);
            expect(settings.warnings).toEqual([expect.stringContaining('cloud.auditRetentionDays')]);
        }
    });
});
