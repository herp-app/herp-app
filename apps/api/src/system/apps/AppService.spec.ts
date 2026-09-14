import _ from 'lodash';
import ConfigurationGenerator from '../../../test/ConfigurationGenerator.js';
import { isolateAppService, setupApps } from '../../../test/appsHarness.js';
import App, { type IApp } from './model/App.js';
import AppSchema from './model/AppSchema.js';
import ConfigurationDAO from '../configurations/ConfigurationDAO.js';
import AppService from './AppService.js';

/**
 * The service itself: the list of apps it owns, and how it answers for them.
 *
 * Everything it *does* — installing, updating, adding, reconciling, steering containers — lives in
 * its own file now, and so do those tests. What is left here is the registry: what the core knows
 * about the apps, and that reading it does not lose anything.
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
});
