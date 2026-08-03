import { MicroserviceInstallSchema } from './MicroserviceInstallSchema.js';

/**
 * The schema rejects unknown keys, which makes it a silent gate on the whole SDK: anything a
 * service ships that is not listed here turns a working service into `badData` at /install. These
 * cases pin the fields the SDK actually sends today.
 */
describe('MicroserviceInstallSchema', () => {

    it('accepts a migration carrying the version it belongs to', () => {
        const { error } = MicroserviceInstallSchema.validate({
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
        const { error } = MicroserviceInstallSchema.validate({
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
        const { error } = MicroserviceInstallSchema.validate({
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
        const { error } = MicroserviceInstallSchema.validate({
            configurations: [{ type: 'translation', _hid: 'Translation.60225c7f7b6d3248e45a5f00', language: 'de' }],
            permissions: [],
        });

        expect(error).toBeUndefined();
    });
});
