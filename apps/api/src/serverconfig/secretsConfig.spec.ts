import * as Path from 'path';
import nconf from 'nconf';
import { getSecretsConfig } from './index.js';

/**
 * @file Tests for reading the `secrets` server config: no default path, a resolved path, and the
 * warnings for a path that is no path or lies in a folder with the wrong backup rule.
 */

describe('getSecretsConfig', () => {
    afterEach(() => {
        nconf.set('secrets', undefined);
    });

    it('is not configured without a key path', () => {
        nconf.set('secrets', undefined);
        expect(getSecretsConfig()).toEqual({ keyPath: undefined, warnings: [] });
        nconf.set('secrets', { keyPath: '' });
        expect(getSecretsConfig()).toEqual({ keyPath: undefined, warnings: [] });
    });

    it('resolves the key path against the working directory', () => {
        nconf.set('secrets', { keyPath: ' secrets/keyring.json ' });
        expect(getSecretsConfig()).toEqual({ keyPath: Path.resolve('secrets/keyring.json'), warnings: [] });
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
});
