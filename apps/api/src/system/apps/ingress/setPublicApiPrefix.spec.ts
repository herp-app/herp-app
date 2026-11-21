import type { IAppFile } from 'herp-types/app';
import {
    IMAGE, addApp, installedApp, isolateAppService, packageImage, setupApps, stubInstallUsers, useAppDataPath, useFakeRuntime,
} from '../../../../test/appsHarness.js';
import FakeContainerRuntime from '../../../../test/FakeContainerRuntime.js';
import AppService from '../AppService.js';

/**
 * @file The operator's word on an app's public api after the install review granted it: the prefix
 * can move to another free, usable one, or be taken away. Granting a public api anew is the install
 * or update review's, so a prefix is only changed where one was granted.
 */
describe('setting the public api prefix', () => {

    isolateAppService();
    const test = setupApps();
    const getRuntime = useFakeRuntime();
    useAppDataPath();

    let runtime: FakeContainerRuntime;
    beforeEach(() => {
        runtime = getRuntime();
    });

    stubInstallUsers(test);

    const packaged = (manifest: Record<string, unknown> = {}, folders: Record<string, Array<IAppFile>> = {}, image = IMAGE) =>
        packageImage(runtime, manifest, folders, image);

    /** An app installed with a public api under `shop`. */
    const withPublicApi = async (): Promise<{ app: AppService; id: string }> => {
        packaged({ publicApi: { prefix: 'shop' } });
        const { app, id } = await addApp(runtime, { package: false });
        await app.getInstallInfo(id);
        await app.installApp(id);
        return { app, id };
    };

    it('moves the prefix to another usable one', async () => {
        const { app, id } = await withPublicApi();
        await app.setPublicApiPrefix(id, 'webshop');
        expect(app.getAppById(id).values.publicApiPrefix).toBe('webshop');
    });

    it('takes the public api away', async () => {
        const { app, id } = await withPublicApi();
        await app.setPublicApiPrefix(id, null);
        expect(app.getAppById(id).values.publicApiPrefix).toBeUndefined();
    });

    it('refuses a reserved or malformed prefix', async () => {
        const { app, id } = await withPublicApi();
        for (const prefix of ['api', '_herp', 'Shop', 'a/b']) {
            await expect(app.setPublicApiPrefix(id, prefix)).rejects.toThrow(/not usable/);
        }
        expect(app.getAppById(id).values.publicApiPrefix).toBe('shop');
    });

    it('refuses a prefix another installed app holds', async () => {
        const { app, id } = await withPublicApi();
        const other = await installedApp(runtime, {
            name: 'webshop-svc', image: 'registry.example/webshop-svc:1.0.0', manifest: { hid: 'App.6af31904518a828c47050284' }, service: app,
        });
        app.getAppById(other.id).values.publicApiPrefix = 'webshop';
        await expect(app.setPublicApiPrefix(id, 'webshop')).rejects.toThrow(/"webshop" is already used/);
    });

    it('grants nothing anew: an app without a granted public api gets no prefix here', async () => {
        const { app, id } = await installedApp(runtime);
        await expect(app.setPublicApiPrefix(id, 'shop')).rejects.toThrow(/install or update review/);
        expect(app.getAppById(id).values.publicApiPrefix).toBeUndefined();
    });
});
