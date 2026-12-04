import { jest } from '@jest/globals';
import * as Fs from 'fs';
import * as Path from 'path';
import nconf from 'nconf';
import Axios from 'axios';
import * as yaml from 'js-yaml';
import type { IAppFile } from 'herp-types/app';
import ConfigurationGenerator from '../../../../test/ConfigurationGenerator.js';
import {
    APP_HID, IMAGE, WORKDIR, addApp, deployedRecord, installedApp, isolateAppService, packageImage,
    registerOnCandidate, registration, setupApps, trackerStub, useAppDataPath, useFakeRuntime,
    stubInstallUsers, writeCredentialsFile,
} from '../../../../test/appsHarness.js';
import type { IApp } from '../model/App.js';
import FakeContainerRuntime from '../../../../test/FakeContainerRuntime.js';
import AppService from '../AppService.js';
import AppError from '../AppError.js';
import ContainerRuntimeService from '../runtime/ContainerRuntimeService.js';
import NoneContainerRuntime from '../runtime/NoneContainerRuntime.js';
import AssetService from '../../assets/AssetService.js';
import AssetTypeService from '../../assetTypes/AssetTypeService.js';
import ContentService from '../../content/ContentService.js';
import UserService from '../../user/UserService.js';
import MigrationService from '../../migrations/MigrationService.js';
import SystemLogMessageService from '../../systemLogMessages/SystemLogMessageService.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import HerpId from '../../utils/idProvider/IdProvider.js';

/**
 * @file Tests the drift repair: the delivered configuration goes back to what the app delivered — but only while
 * the package still hashes to the consent on record.
 */
describe('reapplying the delivered configuration', () => {

    isolateAppService();
    const test = setupApps();
    const getRuntime = useFakeRuntime();
    const getDataPath = useAppDataPath();

    let runtime: FakeContainerRuntime;
    let dataPath: string;
    beforeEach(() => {
        runtime = getRuntime();
        dataPath = getDataPath();
    });

    stubInstallUsers(test);

    const packaged = (manifest: Record<string, unknown> = {}, folders: Record<string, Array<IAppFile>> = {}, image = IMAGE) =>
        packageImage(runtime, manifest, folders, image);

    // The image holds a package before every test — an add that reads nothing has nothing to write.
    beforeEach(() => {
        packaged();
    });

    /** Add the app and install it, the way an operator does. */
    const install = async (): Promise<{ app: AppService; id: string }> => {
        // Not packaged again: a test that re-states the manifest must keep what it stated.
        const { app, id } = await addApp(runtime, { package: false });
        await app.getInstallInfo(id);
        await app.installApp(id);
        return { app, id };
    };

    // Drift repair works only under the consent on record: the unchanged package re-applies,
    // a changed one is refused towards the update path.
    it('reapplies the delivered configuration only while the package matches the consent', async () => {
        const { app, id } = await install();

        await expect(app.reapplyConfiguration(id)).resolves.toEqual({ reapplied: true });

        // The package changes without a review (a new permission — part of the consented
        // payload) — refused, with the way forward named.
        runtime.imageFiles.set(IMAGE, new Map([[`${WORKDIR}/manifest.yml`, [{
            name: 'manifest.yml',
            content: yaml.dump({
                name: 'shipping-svc',
                label: 'Shipping',
                hid: 'App.5e464570b8bb5fe826744444',
                bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
                version: '1.0.0',
                permissions: [{ label: 'Everything', type: 'allow', schema: 'Content__shipping', actions: ['all'] }],
            }),
        }]]]));

        await expect(app.reapplyConfiguration(id)).rejects.toThrow(/no longer matches/);
    });

    // The consent is recorded under the installed version. A registration that moved `version`
    // ahead leaves the package as it was consented, so the repair still runs.
    it('checks the package under the installed version, also when a registration moved the version ahead', async () => {
        const { app, id } = await install();
        const record = app.getAppById(id).values;
        expect(record.installedVersion).toBe('1.0.0');
        record.version = '9.9.9';

        await expect(app.reapplyConfiguration(id)).resolves.toEqual({ reapplied: true });
    });

    // A consent recorded under the old integrity format can never verify — the message must
    // say that, not claim the package changed.
    it('names the legacy consent format instead of claiming the package changed', async () => {
        const { app, id } = await install();
        app.getAppById(id).values.installationChecksum = '$2b$10$legacy-bcrypt-hash';

        await expect(app.reapplyConfiguration(id)).rejects.toThrow(/predates the current integrity format/);
    });
});
