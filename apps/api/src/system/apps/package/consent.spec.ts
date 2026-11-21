import { createHash } from 'crypto';
import type { IPermission } from '../../permissions/Permission.js';
import { installationChecksum, matchesInstallationChecksum, type IAppInstallation } from './consent.js';

/**
 * @file Tests the consent checksum: it is the same for the same package whatever the order of the
 * keys, it covers a package only under the recorded consent, and it covers the ask of an app to
 * act as the user.
 */

/**
 * The consent digest is what a deployed record and a package are compared through, and the two
 * sources assemble that package with their keys in a different order: the app's own `/install`
 * answer as the SDK builds it, the image read as the core reassembles it.
 */
describe('installation checksum', () => {
    const installation: IAppInstallation = {
        configurations: [{ type: 'menu', name: 'a' }],
        permissions: [{ label: 'Masterdata', type: 'allow', schema: 'Content__masterdata', actions: ['read'] } as IPermission],
        migrations: [],
        releases: [],
    };
    // The same package as the other source hands it over: same content, keys in another order.
    const reordered = {
        permissions: installation.permissions,
        configurations: installation.configurations,
        releases: installation.releases,
        migrations: installation.migrations,
    } as IAppInstallation;

    it('is the same for the same package whatever order its keys arrive in', () => {
        expect(installationChecksum(reordered, '1.0.0')).toBe(installationChecksum(installation, '1.0.0'));
        expect(installationChecksum(installation, '1.0.1')).not.toBe(installationChecksum(installation, '1.0.0'));
    });

    it('covers a package only under the consent recorded for it', () => {
        const recorded = installationChecksum(installation, '1.0.0');

        expect(matchesInstallationChecksum(reordered, '1.0.0', recorded)).toBe(true);
        // A consent from before the payload was sorted no longer verifies — the app is
        // installed or updated once through the UI, which records the current digest.
        const unsorted = createHash('sha256')
            .update(JSON.stringify({ version: '1.0.0', installation: reordered }))
            .digest('hex');
        expect(matchesInstallationChecksum(installation, '1.0.0', unsorted)).toBe(false);
        expect(matchesInstallationChecksum(installation, '1.0.0', '')).toBe(false);
        expect(matchesInstallationChecksum(installation, '2.0.0', recorded)).toBe(false);
    });

    // The ask to act as the user is consented to like a permission: a package that adds it is
    // not the package the operator reviewed. Absent, it leaves the digest as it always was —
    // pinned, so every consent recorded before the flag existed keeps verifying.
    it('covers the ask to act as the user, and hashes a package without it as before', () => {
        const recorded = installationChecksum(installation, '1.0.0');
        const asking: IAppInstallation = { ...installation, actAsUser: true };

        expect(recorded).toBe('fd23bac53526100fbfb14b028b3a15520c6a423a81cabd811795ae90b33346e4');
        expect(installationChecksum(asking, '1.0.0')).not.toBe(recorded);
        expect(matchesInstallationChecksum(asking, '1.0.0', recorded)).toBe(false);
        expect(matchesInstallationChecksum(asking, '1.0.0', installationChecksum(asking, '1.0.0'))).toBe(true);
    });
});
