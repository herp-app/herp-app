import { jest } from '@jest/globals';
import type { IAppManifestSettings } from 'herp-types';
import type { IValues } from '../../fields/BaseCollection.js';
import type App from '../model/App.js';
import _ from 'lodash';
import ConfigurationGenerator from '../../../../test/ConfigurationGenerator.js';
import { setupApps } from '../../../../test/appsHarness.js';
import ConfigurationDAO from '../../configurations/ConfigurationDAO.js';
import SystemLogMessageService from '../../systemLogMessages/SystemLogMessageService.js';
import ValidationError from '../../schemas/ValidationError.js';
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

        await service.removeApp(app);
        await service.removeApp(appWith());

        expect(stored).toEqual([{ ...documentOf(app, { url: 'http://pdf:3000' }), _hid: appOwnedHid('AppSettings', app._hid.toString()), deleted: true }]);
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
});
