import { AppInstallSchema } from './AppInstallSchema.js';

/**
 * @file The key `feature` on a shipped migration: the hid of the feature the migration belongs to.
 * The gate takes a Feature hid and nothing else. Whether the package delivers that feature is
 * checked later, by validateAppMigrations.
 */

const FEATURE_HID = 'Feature.6b0ea98035edb0b9cce64534';

/** An installation answer with one migration that carries `feature`. */
function withFeature(feature: unknown): Record<string, unknown> {
    return {
        configurations: [],
        permissions: [],
        migrations: [{
            bundle: 'shipping',
            version: '1.1.0',
            label: 'adds the tracking code',
            feature,
            operations: [{ action: 'ensureField', params: { name: 'trackingCode' } }],
        }],
    };
}

describe('AppInstallSchema and the feature of a migration', () => {

    it('accepts a migration that names a Feature hid', () => {
        expect(AppInstallSchema.validate(withFeature(FEATURE_HID)).error).toBeUndefined();
    });

    it.each([
        { title: 'a feature name', feature: 'tracking' },
        { title: 'the hid of another type', feature: 'Form.6b0ed2186c7cc35bedfa332c' },
        { title: 'a Feature prefix with a short id', feature: 'Feature.6b0ea980' },
        { title: 'an empty text', feature: '' },
        { title: 'null', feature: null },
        { title: 'a number', feature: 3 },
    ])('refuses $title', ({ feature }) => {
        expect(AppInstallSchema.validate(withFeature(feature)).error?.message).toContain('migrations[0].feature');
    });
});
