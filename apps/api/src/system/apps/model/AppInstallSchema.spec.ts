import { AppInstallSchema } from './AppInstallSchema.js';

/**
 * @file The schema rejects unknown keys, which makes it a silent gate on the whole SDK: anything a
 * app ships that is not listed here turns a working app into `badData` at /install. These
 * cases pin the fields the SDK actually sends today, `actAsUser` as a strict boolean among them.
 */
describe('AppInstallSchema', () => {

    it('accepts a migration carrying the version it belongs to', () => {
        const { error } = AppInstallSchema.validate({
            configurations: [],
            permissions: [],
            migrations: [{
                bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
                version: '1.1.0',
                label: 'adds the tracking field',
                operations: [{ action: 'ensureField', params: { name: 'tracking' } }],
            }],
        });

        expect(error).toBeUndefined();
    });


    it('rejects a migration that does not say which version it belongs to', () => {
        const { error } = AppInstallSchema.validate({
            configurations: [],
            permissions: [],
            migrations: [{
                bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
                label: 'adds the tracking field',
                operations: [{ action: 'ensureField', params: { name: 'tracking' } }],
            }],
        });

        expect(error?.message).toContain('version');
    });


    it('accepts shipped release notes', () => {
        const { error } = AppInstallSchema.validate({
            configurations: [],
            permissions: [],
            releases: [
                { version: '1.1.0', notes: '---\nbreaking: true\n---\nRe-print your labels.' },
                // A version may ship an empty file — it says "nothing worth reporting", which is
                // different from shipping no file at all.
                { version: '1.0.0', notes: '' },
            ],
        });

        expect(error).toBeUndefined();
    });


    it('accepts a configuration without a name', () => {
        const { error } = AppInstallSchema.validate({
            configurations: [{ type: 'translation', _hid: 'Translation.60225c7f7b6d3248e45a5f00', language: 'de' }],
            permissions: [],
        });

        expect(error).toBeUndefined();
    });


    // The ask to act as the user is consented to, so it is a boolean or nothing — never coerced
    // from a string an author or a yml parser left behind.
    it('accepts publicApi with a usable prefix and refuses anything else', () => {
        const payload = (publicApi: unknown) => ({ configurations: [], permissions: [], publicApi });
        expect(AppInstallSchema.validate(payload({ prefix: 'shop' })).error).toBeUndefined();
        for (const bad of [{ prefix: '_herp' }, { prefix: 'api' }, { prefix: 'Shop' }, {}, { prefix: 'shop', other: 1 }, true]) {
            expect(AppInstallSchema.validate(payload(bad)).error?.message).toContain('publicApi');
        }
    });

    it('accepts actAsUser as a boolean and refuses anything else', () => {
        const payload = (actAsUser: unknown) => ({ configurations: [], permissions: [], actAsUser });

        expect(AppInstallSchema.validate(payload(true)).error).toBeUndefined();
        expect(AppInstallSchema.validate(payload(false)).error).toBeUndefined();
        expect(AppInstallSchema.validate({ configurations: [], permissions: [] }).error).toBeUndefined();
        expect(AppInstallSchema.validate(payload('maybe')).error?.message).toContain('actAsUser');
        expect(AppInstallSchema.validate(payload('true')).error?.message).toContain('actAsUser');
    });
});
