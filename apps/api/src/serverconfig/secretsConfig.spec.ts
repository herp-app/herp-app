import * as Path from 'path';
import nconf from 'nconf';
import { getSecretsConfig } from './index.js';

/**
 * @file Tests for reading the `secrets` server config: no default path, a resolved path, and the
 * warnings for a path that is no path or lies in a folder with the wrong backup rule. Also the
 * `externalApps` switch: off by default, on only when set on purpose, and a warning while it is on.
 */

describe('getSecretsConfig', () => {
    afterEach(() => {
        nconf.set('secrets', undefined);
    });

    it('is not configured without a key path', () => {
        nconf.set('secrets', undefined);
        expect(getSecretsConfig()).toEqual({ keyPath: undefined, externalApps: false, warnings: [] });
        nconf.set('secrets', { keyPath: '' });
        expect(getSecretsConfig()).toEqual({ keyPath: undefined, externalApps: false, warnings: [] });
    });

    it('resolves the key path against the working directory', () => {
        nconf.set('secrets', { keyPath: ' secrets/keyring.json ' });
        expect(getSecretsConfig()).toEqual({ keyPath: Path.resolve('secrets/keyring.json'), externalApps: false, warnings: [] });
    });

    it('warns about a value that is no path and stays unconfigured', () => {
        nconf.set('secrets', { keyPath: 42 });
        const settings = getSecretsConfig();
        expect(settings.keyPath).toBeUndefined();
        expect(settings.warnings).toEqual([expect.stringContaining('secrets.keyPath is 42')]);
    });

    it('warns about a keyring in the backed-up data folder or the never backed-up keys folder', () => {
        nconf.set('secrets', { keyPath: 'data/secrets/keyring.json' });
        expect(getSecretsConfig().warnings).toEqual([expect.stringContaining('backed up with the database')]);
        nconf.set('secrets', { keyPath: 'keys/secrets/keyring.json' });
        expect(getSecretsConfig().warnings).toEqual([expect.stringContaining('never backed up')]);
    });

    describe('externalApps', () => {
        it('is off when not set or set off', () => {
            nconf.set('secrets', { keyPath: 'secrets/keyring.json' });
            expect(getSecretsConfig().externalApps).toBe(false);
            for (const value of [false, 'false', '0', 'off', 'no']) {
                nconf.set('secrets', { externalApps: value });
                expect(getSecretsConfig()).toEqual({ keyPath: undefined, externalApps: false, warnings: [] });
            }
        });

        it('is on for true, 1, on and yes, and warns that secrets then travel over the network', () => {
            for (const value of [true, 1, ' TRUE ', 'on', 'yes']) {
                nconf.set('secrets', { externalApps: value });
                const settings = getSecretsConfig();
                expect(settings.externalApps).toBe(true);
                expect(settings.warnings).toEqual([expect.stringMatching(/secrets\.externalApps is on.*connection from each of these apps to herp.*https or stays inside a trusted network/)]);
            }
        });

        it('stays off for a value that is neither on nor off, and says so', () => {
            nconf.set('secrets', { externalApps: 'maybe' });
            const settings = getSecretsConfig();
            expect(settings.externalApps).toBe(false);
            expect(settings.warnings).toEqual([expect.stringContaining('secrets.externalApps is "maybe"')]);
        });
    });
});
