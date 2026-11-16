import { jest } from '@jest/globals';
import type { IAppManifestSettings } from 'herp-types';
import type { IValues } from '../../fields/BaseCollection.js';
import type App from '../model/App.js';
import _ from 'lodash';
import nconf from 'nconf';
import ConfigurationGenerator from '../../../../test/ConfigurationGenerator.js';
import { setupApps } from '../../../../test/appsHarness.js';
import { useMemorySecrets } from '../../../../test/memorySecretStore.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import SystemLogMessageService from '../../systemLogMessages/SystemLogMessageService.js';
import ValidationError from '../../schemas/ValidationError.js';
import { SecretStoreError } from '../../secrets/ISecretStore.js';
import SecretService from '../../secrets/SecretService.js';
import AppError from '../AppError.js';
import AppService from '../AppService.js';
import AppSchema from '../model/AppSchema.js';
import { appOwnedHid } from '../model/appOwnedHid.js';
import { AppSettings } from './AppSettingsSchema.js';
import AppSettingsService from './AppSettingsService.js';
import { declaredSettingsSchema } from './settingsSchema.js';

/**
 * @file Spec of the app settings values: a read fills defaults and drops undeclared keys from the raw
 * stored document (a `{{config()}}` text stays literal, a soft-deleted document is none, no document
 * or list item gains a hid); a stored document that does not fit is shown to the admin as stored
 * with its path and rule (a fixed rule for a block, whose own refusal quotes the value), and refused
 * to the app with one warning that names no value; a save builds the whole document in create +
 * strict (an unknown key at any depth, a missing required value and a list below its minimum
 * refused, a removed list item grafting nothing onto the next, the form's top-level `_hid` dropped)
 * and writes it once under the hid derived from the app, first; an app without settings has no
 * values to save; the soft delete; and the document resolved by its derived hid through AppService.
 * Secret settings: a save puts the value into the secret store (owner: the settings hid, path:
 * `values` and the setting's path) and never into the file, keeps it when the form sends its status
 * or nothing, clears it on a clear, and refuses a missing required one and a set the store cannot
 * take. A document the save leaves out or empties takes its secrets with it. The admin view and the
 * server read show only the status or nothing; only the app's own read gets the plain value, and the
 * soft delete of the app removes the secrets, also when the settings document cannot be written.
 * After a save (also one that changes only a secret) the app is told, without waiting for it and
 * with nothing of the values. A save refused before the file is written tells nothing. A save whose
 * secrets fail after the file was written still tells the app. A failed call never fails the save.
 * An app the core does not run (an external app) has secret settings only while the server config
 * sets `secrets.externalApps`. Then they work as for a managed app. Switched off later, the stored
 * secrets stay, but the app's own read leaves them out with one warning per app (again only after
 * the switch was on in between), the admin view
 * shows the field as not available, and a save cannot set one. The app record takes its secrets
 * with it in any case.
 */

const SETTINGS: IAppManifestSettings = {
    fields: {
        url: { fieldType: 'string', label: 'Gotenberg URL', defaultValue: 'http://gotenberg:3000' },
        timeout: { fieldType: 'number', optional: true },
        mode: { fieldType: 'enumeration', items: { fast: 'Fast', safe: 'Safe' }, defaultValue: 'safe' },
        endpoints: {
            fieldType: 'multiple',
            optional: true,
            options: { max: 3 },
            items: { fieldType: 'document', fields: { path: { fieldType: 'string' }, outputFields: { fieldType: 'string', optional: true } } },
        },
        hosts: { fieldType: 'multiple', optional: true, options: { min: 2 }, items: { fieldType: 'string' } },
        smtp: { fieldType: 'document', optional: true, fields: { host: { fieldType: 'string' }, port: { fieldType: 'number', defaultValue: 25 } } },
        output: { fieldType: 'block', optional: true, fields: { pdf: { fieldType: 'string' }, png: { fieldType: 'number' } } },
    },
};

describe('AppSettingsService', () => {

    setupApps([]);

    /** The settings documents "on disk" — what ConfigurationDAO holds. */
    let stored: Array<IValues>;
    let service: AppSettingsService;

    beforeEach(() => {
        stored = [];
        service = new AppSettingsService();
        jest.spyOn(ConfigurationDAO.getInstance(), 'getAll').mockImplementation(async (type?: string) =>
            stored.filter((document) => type === undefined || document.type === type));
        jest.spyOn(ConfigurationDAO.getInstance(), 'set').mockImplementation(async (data: IValues) => {
            const index = stored.findIndex((document) => document.type === data.type && document.name === data.name && String(document.bundle) === String(data.bundle));
            if (index >= 0) {
                stored.splice(index, 1);
            }
            stored.push(_.cloneDeep(data));
        });
    });

    /** An app record whose manifest declares `settings`. */
    function appWith(settings: IAppManifestSettings | null = SETTINGS): App {
        const record = ConfigurationGenerator.apps.app();
        const bare = new AppSchema().build(record);
        return new AppSchema().build({ ...record, settingsSchema: declaredSettingsSchema(settings, bare) });
    }

    /** The settings document of an app, as it would lie on disk. */
    const documentOf = (app: App, values: unknown, extra: IValues = {}): IValues =>
        ({ type: 'appSettings', bundle: app.bundle.toString(), name: app.name, app: app._hid.toString(), values, ...extra });

    const storedOf = (app: App): IValues | undefined => stored.find((document) => document.app === app._hid.toString());

    /** What a call throws — or nothing. */
    async function refusal(call: () => Promise<unknown>): Promise<Error | undefined> {
        try {
            await call();
        } catch (e) {
            return e as Error;
        }
        return undefined;
    }

    describe('reading', () => {
        it('fills defaults and drops undeclared keys, and keeps a {{config()}} text literal', async () => {
            const app = appWith();
            stored.push(documentOf(app, { url: '{{config(pdf.url)}}', smtp: { host: 'mail' }, endpoints: [{ path: '/a' }], gone: 'old' }));

            const view = await service.view(app);

            expect(view.values).toEqual({ url: '{{config(pdf.url)}}', mode: 'safe', smtp: { host: 'mail', port: 25 }, endpoints: [{ path: '/a' }] });
            // Nothing for the form to send back into a strict save: no hid on a document or a list item.
            expect(JSON.stringify(view.values)).not.toContain('_hid');
            expect(view.error).toBeUndefined();
            expect(Object.keys(view.schema)).toEqual(Object.keys(SETTINGS.fields));
            expect(await service.ownSettings(app)).toEqual({ values: view.values });
        });

        it('reads the top-level defaults when nothing is stored, or only a soft-deleted document', async () => {
            const app = appWith();
            expect((await service.view(app)).values).toEqual({ url: 'http://gotenberg:3000', mode: 'safe' });

            stored.push(documentOf(app, { url: 'http://pdf:3000' }, { deleted: true }));
            expect((await service.ownSettings(app)).values).toEqual({ url: 'http://gotenberg:3000', mode: 'safe' });
        });

        it('shows a misfit to the admin as stored with its path and rule, and refuses it to the app with one warning', async () => {
            const app = appWith();
            const values = { url: 'http://pdf:3000', endpoints: [{ path: '/a' }, { path: { leaked: 'top-secret' } }] };
            stored.push(documentOf(app, values));
            const log = jest.spyOn(SystemLogMessageService.getInstance(), 'log');

            expect(await service.view(app)).toMatchObject({ values, error: 'endpoints.1.path: "value" must be a string' });

            const refused = await refusal(() => service.ownSettings(app));
            expect(refused).toBeInstanceOf(AppError);
            expect(refused).toMatchObject({ status: 'badData' });
            expect(refused?.message).toContain('endpoints.1.path');
            expect(log).toHaveBeenCalledTimes(1);
            expect(log.mock.calls[0][0]).toMatchObject({ variant: 'warning', details: 'endpoints.1.path: "value" must be a string' });
            expect(JSON.stringify(log.mock.calls)).not.toContain('top-secret');
            expect(refused?.message).not.toContain('top-secret');
            log.mockRestore();
        });

        it('names a block that does not fit by its path and rule, never by its value', async () => {
            const app = appWith();
            const log = jest.spyOn(SystemLogMessageService.getInstance(), 'log');

            for (const [output, rule] of [
                ['top-secret', '"value" must be an object naming one branch'],
                [{ pdf: 'a4', leaked: 'top-secret' }, '"value" must name one branch only'],
            ] as const) {
                stored = [documentOf(app, { output })];
                expect((await service.view(app)).error).toBe(`output: ${rule}`);
                expect((await refusal(() => service.ownSettings(app)))?.message).toContain(`(output: ${rule})`);
            }
            expect(log).toHaveBeenCalledTimes(2);
            expect(JSON.stringify(log.mock.calls)).not.toContain('top-secret');
            log.mockRestore();
        });

        it('answers an app without settings with an empty schema and no values, whatever is stored', async () => {
            const app = appWith(null);
            stored.push(documentOf(app, { url: 'http://pdf:3000' }));

            expect(await service.view(app)).toEqual({ schema: {}, values: {} });
            expect(await service.ownSettings(app)).toEqual({ values: {} });
        });
    });

    describe('saving', () => {
        it('writes the whole document once, its derived hid first, the form\'s _hid dropped, and answers the view', async () => {
            const app = appWith();
            const write = jest.spyOn(ConfigurationDAO.getInstance(), 'set');
            stored.push(documentOf(app, { url: 'http://old:3000' }, { _hid: 'AppSettings.6ad000000000000000000001' }));

            const view = await service.save(app, { values: { _hid: 'Form.6ad000000000000000000002', url: 'http://pdf:3000', timeout: 30 } });

            expect(write).toHaveBeenCalledTimes(1);
            expect(write.mock.calls[0][1]).toEqual({ directory: 'system/apps' });
            const document = storedOf(app)!;
            expect(Object.keys(document)[0]).toBe('_hid');
            expect(document).toEqual({ ...documentOf(app, { url: 'http://pdf:3000', timeout: 30, mode: 'safe' }), _hid: appOwnedHid('AppSettings', app._hid.toString()) });
            expect(view.values).toEqual({ url: 'http://pdf:3000', timeout: 30, mode: 'safe' });
        });

        it('refuses an unknown key at any depth, a missing required value and a list below its minimum — and writes nothing', async () => {
            const app = appWith();
            const write = jest.spyOn(ConfigurationDAO.getInstance(), 'set');
            const save = (values: Record<string, unknown>) => refusal(() => service.save(app, { values }));

            expect(await save({ extra: true })).toMatchObject({ path: ['extra'], errorText: 'This field is not valid' });
            expect(await save({ endpoints: [{ path: '/a', extra: true }] })).toMatchObject({ path: ['extra'], errorText: 'This field is not valid' });
            expect(await save({ smtp: { port: 587 } })).toMatchObject({ path: ['values', 'smtp', 'host'] });
            expect(await save({ endpoints: [{ outputFields: 'x' }] })).toMatchObject({ path: ['values', 'endpoints', '0', 'path'] });
            expect(await save({ hosts: ['a'] })).toBeInstanceOf(ValidationError);
            expect(await save({ endpoints: [{ path: '/a' }, { path: '/b' }, { path: '/c' }, { path: '/d' }] })).toBeInstanceOf(ValidationError);
            expect(write).not.toHaveBeenCalled();
        });

        it('stores a list as sent: a removed item grafts nothing onto the one that moves into its place', async () => {
            const app = appWith();
            stored.push(documentOf(app, { endpoints: [{ path: '/a', outputFields: 'pdf' }, { path: '/b' }] }));

            await service.save(app, { values: { endpoints: [{ path: '/b' }] } });

            expect(storedOf(app)?.values).toEqual({ url: 'http://gotenberg:3000', mode: 'safe', endpoints: [{ path: '/b' }] });
        });

        it('brings the default back for a cleared optional setting, and drops what the schema no longer declares', async () => {
            const app = appWith({ fields: { url: { fieldType: 'string', optional: true, defaultValue: 'http://gotenberg:3000' } } });
            stored.push(documentOf(app, { url: 'http://pdf:3000', gone: 'old' }));

            await service.save(app, { values: {} });

            expect(storedOf(app)?.values).toEqual({ url: 'http://gotenberg:3000' });
        });

        // The settings form sends an emptied field as null (FormAction): it is left out of the
        // file, so the read falls back to the current default instead of pinning it.
        it('leaves an emptied setting out of the file, and the read shows its default', async () => {
            const app = appWith({ fields: { url: { fieldType: 'string', optional: true, defaultValue: 'http://gotenberg:3000' }, mode: { fieldType: 'string', optional: true } } });
            stored.push(documentOf(app, { url: 'http://pdf:3000', mode: 'fast' }));

            await service.save(app, { values: { url: null, mode: null } });

            expect(storedOf(app)?.values ?? {}).toEqual({});
            expect((await service.view(app)).values).toEqual({ url: 'http://gotenberg:3000' });
        });

        it('refuses a save for an app without settings', async () => {
            const app = appWith(null);

            expect(await refusal(() => service.save(app, { values: {} }))).toMatchObject({ status: 'badData', message: `The app "${app.name}" declares no settings` });
        });
    });

    it('soft-deletes the document with its app, under the derived hid, keeping the values', async () => {
        const app = appWith();
        stored.push(documentOf(app, { url: 'http://pdf:3000' }, { _hid: 'AppSettings.6ad000000000000000000001' }));
        // Every app record takes its secrets with it; there is no store in this spec.
        const clearOwner = jest.spyOn(SecretService.getInstance(), 'clearOwner').mockResolvedValue(undefined);

        await service.removeApp(app);
        await service.removeApp(appWith());

        expect(stored).toEqual([{ ...documentOf(app, { url: 'http://pdf:3000' }), _hid: appOwnedHid('AppSettings', app._hid.toString()), deleted: true }]);
        expect(clearOwner).toHaveBeenCalledWith(appOwnedHid('AppSettings', app._hid.toString()), 'system');
        clearOwner.mockRestore();
    });

    it('is resolved by its derived hid through AppService, read like the app reads it', async () => {
        const app = appWith();
        const other = appWith();
        stored.push(documentOf(app, { url: 'http://pdf:3000' }));
        const apps = new AppService();
        apps.allApps.push(other, app);

        const resolved = await apps.getAppSettingsByHid(appOwnedHid('AppSettings', app._hid.toString()));

        expect(resolved).toBeInstanceOf(AppSettings);
        expect(resolved?.values).toEqual({ ...documentOf(app, { url: 'http://pdf:3000', mode: 'safe' }), _hid: appOwnedHid('AppSettings', app._hid.toString()) });
        expect(await apps.getAppSettingsByHid(appOwnedHid('AppInstance', app._hid.toString()))).toBeUndefined();
    });

    describe('secret settings', () => {
        const SECRET_SETTINGS: IAppManifestSettings = {
            fields: {
                share: { fieldType: 'string', optional: true },
                password: { fieldType: 'secret', optional: true },
                smb: { fieldType: 'document', optional: true, fields: { user: { fieldType: 'string' }, password: { fieldType: 'secret' } } },
            },
        };
        const ADMIN = 'Content__system__users.6af9ae13e2be2cb4f94852ee';

        const secrets = useMemorySecrets();
        let store: ReturnType<typeof secrets>['store'];
        let logged: ReturnType<typeof secrets>['logged'];

        beforeEach(() => {
            ({ store, logged } = secrets());
        });

        /** An app the core runs, which declares secret settings. */
        function managedApp(settings: IAppManifestSettings = SECRET_SETTINGS): App {
            const record = { ...ConfigurationGenerator.apps.app(), managed: true };
            const bare = new AppSchema().build(record);
            return new AppSchema().build({ ...record, settingsSchema: declaredSettingsSchema(settings, bare) });
        }
        const ownerOf = (app: App) => appOwnedHid('AppSettings', app._hid.toString());
        const secretOf = (app: App, path: string) => store.values.get(`${ownerOf(app)}|${path}`);

        it('puts a set secret into the secret store and never into the file, and the admin view shows only its status', async () => {
            const app = managedApp();

            const view = await service.save(app, { values: { share: 'files', password: { $secret: 'set', value: 'hunter2' }, smb: { user: 'scan', password: { $secret: 'set', value: 'smb-pass' } } } }, ADMIN);

            expect(storedOf(app)?.values).toEqual({ share: 'files', smb: { user: 'scan' } });
            expect(secretOf(app, 'values/password')).toBe('hunter2');
            expect(secretOf(app, 'values/smb/password')).toBe('smb-pass');
            expect(view.values).toEqual({ share: 'files', password: { $secretStatus: 'set' }, smb: { user: 'scan', password: { $secretStatus: 'set' } } });
            expect((await service.view(app)).values).toEqual(view.values);
            expect(logged.map((entry) => entry.message)).toContain(`Secret values/password of ${ownerOf(app)} was set by ${ADMIN}.`);
            expect(JSON.stringify([stored, view, logged])).not.toMatch(/hunter2|smb-pass/);
        });

        it('keeps a secret when the form sends its status or leaves it out, and removes it on a clear', async () => {
            const app = managedApp();
            await service.save(app, { values: { password: { $secret: 'set', value: 'hunter2' } } }, ADMIN);

            await service.save(app, { values: { share: 'a', password: { $secretStatus: 'set' } } }, ADMIN);
            expect(secretOf(app, 'values/password')).toBe('hunter2');
            await service.save(app, { values: { share: 'b' } }, ADMIN);
            expect(secretOf(app, 'values/password')).toBe('hunter2');

            const view = await service.save(app, { values: { share: 'c', password: { $secret: 'clear' } } }, ADMIN);
            expect(secretOf(app, 'values/password')).toBeUndefined();
            expect(view.values).toEqual({ share: 'c' });
        });

        it('refuses a missing required secret, and takes the save once one is stored', async () => {
            const app = managedApp({ fields: { password: { fieldType: 'secret' } } });
            const write = jest.spyOn(ConfigurationDAO.getInstance(), 'set');

            expect(await refusal(() => service.save(app, { values: {} }, ADMIN))).toMatchObject({ path: ['values', 'password'] });
            expect(await refusal(() => service.save(app, { values: { password: { $secret: 'clear' } } }, ADMIN))).toBeInstanceOf(ValidationError);
            expect(write).not.toHaveBeenCalled();

            await service.save(app, { values: { password: { $secret: 'set', value: 'hunter2' } } }, ADMIN);
            expect(await refusal(() => service.save(app, { values: {} }, ADMIN))).toBeUndefined();
            expect(await refusal(() => service.save(app, { values: { password: { $secret: 'clear' } } }, ADMIN))).toBeInstanceOf(ValidationError);
            expect(secretOf(app, 'values/password')).toBe('hunter2');
        });

        it('refuses a set while the store cannot take a secret, and writes nothing', async () => {
            const app = managedApp();
            store.keyringState = 'unconfigured';
            const write = jest.spyOn(ConfigurationDAO.getInstance(), 'set');

            expect(await refusal(() => service.save(app, { values: { share: 'a', password: { $secret: 'set', value: 'hunter2' } } }, ADMIN))).toBeInstanceOf(SecretStoreError);
            expect(write).not.toHaveBeenCalled();
            expect(store.values.size).toBe(0);
        });

        it('refuses a secret operation on a setting that is no secret', async () => {
            const app = managedApp();

            expect(await refusal(() => service.save(app, { values: { share: { $secret: 'set', value: 'hunter2' } } }, ADMIN))).toMatchObject({ path: ['values', 'share'] });
            expect(store.values.size).toBe(0);
        });

        it('gives the plain value to the app\'s own read only, logged with the app, and skips one that cannot be read', async () => {
            const app = managedApp();
            await service.save(app, { values: { share: 'files', password: { $secret: 'set', value: 'hunter2' }, smb: { user: 'scan', password: { $secret: 'set', value: 'smb-pass' } } } }, ADMIN);
            logged.length = 0;

            expect(await service.ownSettings(app)).toEqual({ values: { share: 'files', password: 'hunter2', smb: { user: 'scan', password: 'smb-pass' } } });
            expect(logged.map((entry) => entry.message)).toContain(`Secret values/password of ${ownerOf(app)} was revealed to ${app._hid.toString()}.`);

            store.unreadable.add(`${ownerOf(app)}|values/password`);
            const log = jest.spyOn(SystemLogMessageService.getInstance(), 'log');
            expect(await service.ownSettings(app)).toEqual({ values: { share: 'files', smb: { user: 'scan', password: 'smb-pass' } } });
            expect(log).toHaveBeenCalledWith(expect.objectContaining({ variant: 'warning', category: 'secret' }));
            expect((await service.view(app)).values.password).toEqual({ $secretStatus: 'unreadable' });
            log.mockRestore();
        });

        it('never carries the value in the server read by hid, nor in a misfit the admin sees as stored', async () => {
            const app = managedApp();
            await service.save(app, { values: { share: 'files', password: { $secret: 'set', value: 'hunter2' } } }, ADMIN);
            const apps = new AppService();
            apps.allApps.push(app);

            const resolved = await apps.getAppSettingsByHid(ownerOf(app));
            expect(JSON.stringify(resolved?.values)).not.toContain('hunter2');

            // A value typed into the file by hand at a secret's key is never shown.
            stored = [documentOf(app, { share: 42, password: 'typed-into-the-file' })];
            const view = await service.view(app);
            expect(view.error).toBeDefined();
            expect(view.values).toEqual({ share: 42, password: { $secretStatus: 'set' } });
        });

        it('clears the secrets of a document the save leaves out or empties, so the form read next saves again', async () => {
            const app = managedApp();
            const withSmb = { share: 'files', smb: { user: 'scan', password: { $secret: 'set', value: 'smb-pass' } } };

            await service.save(app, { values: withSmb }, ADMIN);
            const left = await service.save(app, { values: { share: 'files' } }, ADMIN);
            expect(secretOf(app, 'values/smb/password')).toBeUndefined();
            expect(left.values).toEqual({ share: 'files' });
            expect(await refusal(() => service.save(app, { values: left.values }, ADMIN))).toBeUndefined();

            await service.save(app, { values: withSmb }, ADMIN);
            const emptied = await service.save(app, { values: { share: 'files', smb: null } }, ADMIN);
            expect(secretOf(app, 'values/smb/password')).toBeUndefined();
            expect(emptied.values).toEqual({ share: 'files' });
            expect(await refusal(() => service.save(app, { values: { ...emptied.values, share: 'other' } }, ADMIN))).toBeUndefined();
        });

        // C1: the app can act at once, for example write a new sidecar config. The save does not
        // wait for the app, and nothing the app does can fail it.
        describe('telling the app', () => {
            let notify: jest.Mock<(app: App) => Promise<unknown>>;
            let telling: AppSettingsService;

            beforeEach(() => {
                // An app that never answers: the save must not wait for it.
                notify = jest.fn<(app: App) => Promise<unknown>>(() => new Promise<never>(() => undefined));
                telling = new AppSettingsService(notify);
            });

            it('tells the app after a save, also when only a secret changed, and does not wait for it', async () => {
                const app = managedApp();

                await telling.save(app, { values: { share: 'files' } }, ADMIN);
                await telling.save(app, { values: { share: 'files', password: { $secret: 'set', value: 'hunter2' } } }, ADMIN);

                expect(notify).toHaveBeenCalledTimes(2);
                expect(notify.mock.calls.map(([called]) => called)).toEqual([app, app]);
                // Only the app goes along, never what was saved.
                expect(JSON.stringify(notify.mock.calls)).not.toContain('hunter2');
            });

            it('tells nothing when the save is refused', async () => {
                const app = managedApp();
                store.keyringState = 'unconfigured';

                expect(await refusal(() => telling.save(app, { values: { unknown: 'x' } }, ADMIN))).toBeInstanceOf(ValidationError);
                expect(await refusal(() => telling.save(app, { values: { password: { $secret: 'set', value: 'hunter2' } } }, ADMIN))).toBeInstanceOf(SecretStoreError);

                expect(notify).not.toHaveBeenCalled();
            });

            // The file is written before the secrets. When a secret cannot be stored, the save
            // fails, but the other values in the file did change. The app must hear about them.
            it('tells the app when a secret fails after the file was written', async () => {
                const app = managedApp();
                const set = jest.spyOn(SecretService.getInstance(), 'set').mockRejectedValueOnce(new Error('store down'));

                expect(await refusal(() => telling.save(app, { values: { share: 'files', password: { $secret: 'set', value: 'hunter2' } } }, ADMIN))).toBeInstanceOf(Error);

                expect(storedOf(app)?.values).toEqual({ share: 'files' });
                expect(notify).toHaveBeenCalledTimes(1);
                set.mockRestore();
            });

            it('saves also when telling the app fails', async () => {
                const app = managedApp();
                notify.mockRejectedValue(new Error('app offline'));

                expect(await refusal(() => telling.save(app, { values: { share: 'files' } }, ADMIN))).toBeUndefined();
                expect(storedOf(app)?.values).toEqual({ share: 'files' });
            });
        });

        describe('of an app the core does not run', () => {
            const NOT_AVAILABLE = /secrets\.externalApps/;
            const switchExternalApps = (on: boolean) => nconf.set('secrets', on ? { externalApps: true } : undefined);

            beforeEach(() => switchExternalApps(true));
            afterEach(() => switchExternalApps(false));

            /** An external app with secret settings, taken in while the switch is on. */
            function externalApp(settings: IAppManifestSettings = SECRET_SETTINGS): App {
                const record = ConfigurationGenerator.apps.app();
                const bare = new AppSchema().build(record);
                return new AppSchema().build({ ...record, settingsSchema: declaredSettingsSchema(settings, bare) });
            }
            type ViewField = { options?: Record<string, unknown>; optional?: boolean; description?: string; fields?: Record<string, ViewField> };
            const viewFields = async (app: App) => (await service.view(app)).schema as unknown as Record<string, ViewField>;

            it('works as for a managed app while the switch is on', async () => {
                const app = externalApp();

                const view = await service.save(app, { values: { share: 'files', password: { $secret: 'set', value: 'hunter2' } } }, ADMIN);

                expect(secretOf(app, 'values/password')).toBe('hunter2');
                expect(view.values).toEqual({ share: 'files', password: { $secretStatus: 'set' } });
                expect((await viewFields(app)).password.options?.disabled).toBeUndefined();
                expect(await service.ownSettings(app)).toEqual({ values: { share: 'files', password: 'hunter2' } });
            });

            it('keeps the stored secrets when the switch goes off, but the app\'s own read leaves them out with one warning per app until the switch is on again', async () => {
                const app = externalApp();
                await service.save(app, { values: { share: 'files', password: { $secret: 'set', value: 'hunter2' }, smb: { user: 'scan', password: { $secret: 'set', value: 'smb-pass' } } } }, ADMIN);
                switchExternalApps(false);
                logged.length = 0;
                const log = jest.spyOn(SystemLogMessageService.getInstance(), 'log');

                const own = await service.ownSettings(app);

                expect(own).toEqual({ values: { share: 'files', smb: { user: 'scan' } } });
                expect(JSON.stringify(own)).not.toMatch(/hunter2|smb-pass/);
                expect(log).toHaveBeenCalledTimes(1);
                expect(log).toHaveBeenCalledWith(expect.objectContaining({ variant: 'warning', category: 'secret', message: expect.stringMatching(NOT_AVAILABLE) }));
                expect(logged.map((entry) => entry.message).join()).not.toContain('revealed');
                expect(secretOf(app, 'values/password')).toBe('hunter2');
                expect(secretOf(app, 'values/smb/password')).toBe('smb-pass');

                // A second read leaves them out again, but writes no new warning.
                expect(await service.ownSettings(app)).toEqual({ values: { share: 'files', smb: { user: 'scan' } } });
                expect(log).toHaveBeenCalledTimes(1);

                // Switched on, the app gets them again. Switched off once more, the next read warns again.
                switchExternalApps(true);
                expect((await service.ownSettings(app)).values.password).toBe('hunter2');
                switchExternalApps(false);
                log.mockClear();
                await service.ownSettings(app);
                await service.ownSettings(app);
                expect(log).toHaveBeenCalledTimes(1);
                expect(log).toHaveBeenCalledWith(expect.objectContaining({ variant: 'warning', category: 'secret', message: expect.stringMatching(NOT_AVAILABLE) }));
                log.mockRestore();
            });

            it('shows a secret field as not available in the admin view while the switch is off, and a save keeps the stored value', async () => {
                const app = externalApp();
                await service.save(app, { values: { share: 'files', smb: { user: 'scan', password: { $secret: 'set', value: 'smb-pass' } } } }, ADMIN);
                switchExternalApps(false);

                const view = await service.view(app);
                const fields = view.schema as unknown as Record<string, ViewField>;
                expect(fields.password).toMatchObject({ options: { disabled: true }, optional: true, description: expect.stringMatching(NOT_AVAILABLE) });
                expect(fields.smb.fields?.password).toMatchObject({ options: { disabled: true }, optional: true, description: expect.stringMatching(/A value is stored and kept/) });
                expect(view.values).toEqual({ share: 'files', smb: { user: 'scan' } });
                // The schema on the app record stays as it is.
                expect((app.values.settingsSchema?.fields as unknown as Record<string, ViewField>).password.options?.disabled).toBeUndefined();

                // The form sends back what it read: the stored secret stays.
                expect(await refusal(() => service.save(app, { values: { ...view.values, share: 'other' } }, ADMIN))).toBeUndefined();
                expect(secretOf(app, 'values/smb/password')).toBe('smb-pass');
            });

            it('refuses a save that sets a secret while the switch is off, naming the switch, and writes nothing', async () => {
                const app = externalApp({ fields: { share: { fieldType: 'string', optional: true }, password: { fieldType: 'secret' } } });
                switchExternalApps(false);
                const write = jest.spyOn(ConfigurationDAO.getInstance(), 'set');

                const error = await refusal(() => service.save(app, { values: { password: { $secret: 'set', value: 'hunter2' } } }, ADMIN));

                expect(error).toBeInstanceOf(AppError);
                expect(error?.message).toMatch(NOT_AVAILABLE);
                expect(write).not.toHaveBeenCalled();
                expect(store.values.size).toBe(0);
                // A required secret that is not available does not block the other settings.
                expect(await refusal(() => service.save(app, { values: { share: 'files' } }, ADMIN))).toBeUndefined();
            });

            it('removes the secrets with the app record, also while the switch is off', async () => {
                const app = externalApp();
                await service.save(app, { values: { password: { $secret: 'set', value: 'hunter2' } } }, ADMIN);
                switchExternalApps(false);

                await service.removeApp(app);

                expect(store.values.size).toBe(0);
            });
        });

        it('removes the secrets with the app record', async () => {
            const app = managedApp();
            await service.save(app, { values: { password: { $secret: 'set', value: 'hunter2' } } }, ADMIN);

            await service.removeApp(app);

            expect(store.values.size).toBe(0);
        });

        it('removes the secrets with the app record also when the settings document cannot be written', async () => {
            const app = managedApp();
            await service.save(app, { values: { password: { $secret: 'set', value: 'hunter2' } } }, ADMIN);
            jest.spyOn(ConfigurationDAO.getInstance(), 'set').mockRejectedValue(new Error('disk full'));

            expect(await refusal(() => service.removeApp(app))).toMatchObject({ message: 'disk full' });
            expect(store.values.size).toBe(0);
        });
    });
});
