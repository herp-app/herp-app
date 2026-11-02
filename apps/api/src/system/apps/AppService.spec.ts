import _ from 'lodash';
import ConfigurationGenerator from '../../../test/ConfigurationGenerator.js';
import { isolateAppService, setupApps } from '../../../test/appsHarness.js';
import App, { type IApp } from './model/App.js';
import AppSchema from './model/AppSchema.js';
import ConfigurationDAO from '../configurations/ConfigurationDAO.js';
import AppService, { type IAppInstallation } from './AppService.js';
import type { IPermission } from '../permissions/Permission.js';
import { createHash } from 'crypto';

/**
 * @file The service itself: the list of apps it owns, and how it answers for them.
 *
 * Everything it *does* — installing, updating, adding, reconciling, steering containers — lives in
 * its own file now, and so do those tests. What is left here is the registry: what the core knows
 * about the apps, that reading it does not lose anything, and the consent digest — which covers
 * an app's ask to act as the user without moving a digest recorded for a package that never made it.
 */
describe('AppService', () => {

    isolateAppService();

    const app1: IApp = ConfigurationGenerator.apps.app();
    const app2: IApp = {
        ...ConfigurationGenerator.apps.app(),
        host: '127.0.0.1:9002',
        version: 'v2.0.2.1.04.14-Pandemic-Edition',
        installed: true,
    };

    const test = setupApps([app1, app2]);

    it('smoke test', () => {
        expect(AppService.getInstance()).toBeInstanceOf(AppService);
    });

    it('should load all apps', async () => {
        // Arrange
        const appService = AppService.getInstance();

        // Act
        await appService.init();

        // Assert
        expect(appService.getApps().data).toHaveLength(2);
        expect(appService.getApps().data[0]).toBeInstanceOf(App);
        expect(appService.getApps().data[0].name).toEqual(app1.name);
    });

    it('should load all apps and update configs without miss the _hid', async () => {
        // Arrange
        let myApp = [_.cloneDeep(app1), _.cloneDeep(app2)];
        delete myApp[0]._hid;
        delete myApp[1]._hid;

        test.mocks.ConfigurationService.getConfigurationsByType.mockImplementationOnce(async () => myApp);
        const appService = AppService.getInstance();

        // Act
        await appService.init();

        // Assert
        expect(appService.getApps().data).toHaveLength(2);
        expect(appService.getApps().data[0]).toBeInstanceOf(App);
        expect(appService.getApps().data[0].label).toEqual(app1.label);
        // Two apps, each persisted as record + instance.
        expect(test.mocks.ConfigurationDAO.set).toHaveBeenCalledTimes(4);
    });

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
            const service = AppService.getInstance();

            expect(service.installationChecksum(reordered, '1.0.0')).toBe(service.installationChecksum(installation, '1.0.0'));
            expect(service.installationChecksum(installation, '1.0.1')).not.toBe(service.installationChecksum(installation, '1.0.0'));
        });

        it('covers a package only under the consent recorded for it', () => {
            const service = AppService.getInstance();
            const recorded = service.installationChecksum(installation, '1.0.0');

            expect(service.matchesInstallationChecksum(reordered, '1.0.0', recorded)).toBe(true);
            // A consent from before the payload was sorted no longer verifies — the app is
            // installed or updated once through the UI, which records the current digest.
            const unsorted = createHash('sha256')
                .update(JSON.stringify({ version: '1.0.0', installation: reordered }))
                .digest('hex');
            expect(service.matchesInstallationChecksum(installation, '1.0.0', unsorted)).toBe(false);
            expect(service.matchesInstallationChecksum(installation, '1.0.0', '')).toBe(false);
            expect(service.matchesInstallationChecksum(installation, '2.0.0', recorded)).toBe(false);
        });

        // The ask to act as the user is consented to like a permission: a package that adds it is
        // not the package the operator reviewed. Absent, it leaves the digest as it always was —
        // pinned, so every consent recorded before the flag existed keeps verifying.
        it('covers the ask to act as the user, and hashes a package without it as before', () => {
            const service = AppService.getInstance();
            const recorded = service.installationChecksum(installation, '1.0.0');
            const asking: IAppInstallation = { ...installation, actAsUser: true };

            expect(recorded).toBe('fd23bac53526100fbfb14b028b3a15520c6a423a81cabd811795ae90b33346e4');
            expect(service.installationChecksum(asking, '1.0.0')).not.toBe(recorded);
            expect(service.matchesInstallationChecksum(asking, '1.0.0', recorded)).toBe(false);
            expect(service.matchesInstallationChecksum(asking, '1.0.0', service.installationChecksum(asking, '1.0.0'))).toBe(true);
        });
    });
});
