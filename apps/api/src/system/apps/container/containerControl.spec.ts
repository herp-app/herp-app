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
    stubInstallUsers, watchAppStates, writeCredentialsFile,
} from '../../../../test/appsHarness.js';
import type { IApp } from '../model/App.js';
import FakeContainerRuntime from '../runtime/FakeContainerRuntime.js';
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
 * @file Spec of steering the container of an app the core runs, and refusing to steer one it
 * does not. Each start, stop and restart tells the browser with `app:state` that the state changed.
 * The log of the container is read with a tail and a since time, only for an app the core runs
 * and only once it has a container.
 */
describe('container control', () => {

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
    const appStates = watchAppStates();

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

    it('starts, stops and restarts the container and persists the status', async () => {
        const { app, id } = await install();

        expect((await app.stopService(id)).containerStatus).toBe('exited');
        expect((await app.startService(id)).containerStatus).toBe('running');
        expect((await app.restartService(id)).containerStatus).toBe('running');
    });

    it('announces each start, stop and restart with app:state', async () => {
        const { app, id } = await install();
        const before = appStates().length;

        await app.stopService(id);
        await app.startService(id);
        await app.restartService(id);

        expect(appStates().slice(before)).toEqual([id, id, id]);
    });

    it('reads the log of the container with a tail and a since time', async () => {
        const { app, id } = await install();
        const containerId = String(app.requireAppById(id).values.containerId);
        runtime.containerLogs.set(containerId, [
            { stream: 'stdout', time: '2026-11-15T10:00:00.100000000Z', line: 'one' },
            { stream: 'stderr', time: '2026-11-15T10:00:01.250000000Z', line: 'two' },
            { stream: 'stdout', time: '2026-11-15T10:00:02.000000000Z', line: 'three' },
        ]);
        const asked = jest.spyOn(runtime, 'logs');

        expect((await app.getLogs(id, { tail: 2 })).map((entry) => entry.line)).toEqual(['two', 'three']);
        // The since time of the client turns into seconds for docker, and that line comes again.
        expect((await app.getLogs(id, { tail: 200, since: '2026-11-15T10:00:01.25Z' })).map((entry) => entry.line)).toEqual(['two', 'three']);
        expect(asked).toHaveBeenLastCalledWith(containerId, { tail: 200, since: 1794736801.25 });
    });

    it('refuses a since that is no time', async () => {
        const { app, id } = await install();
        await expect(app.getLogs(id, { tail: 10, since: 'yesterday' })).rejects.toMatchObject({ status: 'badData' });
    });

    it('refuses to read the log of a non-managed app', async () => {
        const app = AppService.getInstance();
        const registered = await app.registerApp(registration('127.0.0.1:6100'));
        await expect(app.getLogs(registered._hid.toString(), { tail: 10 })).rejects.toMatchObject({ status: 'badData' });
    });

    it('refuses to read the log of a managed app that has no container yet, and says so', async () => {
        // Added but not installed: the core runs this app, but there is no container to read.
        const { app, id } = await addApp(runtime, { package: false });

        await expect(app.getLogs(id, { tail: 10 })).rejects.toMatchObject({
            status: 'badData',
            message: expect.stringMatching(/has no container yet/),
        });
    });

    it('refuses lifecycle control on a non-managed app', async () => {
        const app = AppService.getInstance();
        const registered = await app.registerApp(registration('127.0.0.1:6100'));
        await expect(app.startService(registered._hid.toString())).rejects.toBeInstanceOf(AppError);
    });
});
