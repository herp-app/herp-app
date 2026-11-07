import { jest } from '@jest/globals';
import type { IAppSettingsSchema } from 'herp-types';
import type AppService from '../AppService.js';
import type { AppRecordPatch } from '../AppService.js';
import ConfigurationGenerator from '../../../../test/ConfigurationGenerator.js';
import { setupApps } from '../../../../test/appsHarness.js';
import AppError from '../AppError.js';
import type App from '../model/App.js';
import AppSchema from '../model/AppSchema.js';
import { declaredSettingsSchema, putSettingsSchemaInForce, settingsFieldHid } from './settingsSchema.js';

/**
 * @file Spec of the settings schema intake: a manifest's block becomes complete field definitions
 * with a hid derived from the app and the path; a field type, key or key name a setting cannot have,
 * an enumeration without choices and a definition its field class refuses fail the whole block with
 * the setting's path; and the write that puts a schema in force clears it when the block is gone and
 * writes nothing when it is unchanged.
 */

describe('settingsSchema', () => {

    setupApps([]);

    let app: App;
    beforeEach(() => {
        app = new AppSchema().build(ConfigurationGenerator.apps.app());
    });
    const declare = (fields: Record<string, unknown>) => declaredSettingsSchema({ fields }, app);
    const fieldsOf = (schema: IAppSettingsSchema | undefined) => schema?.fields as unknown as Record<string, Record<string, unknown>>;

    it('fills in each definition with a hid derived from the app and its path, at any depth', () => {
        const fields = fieldsOf(declare({
            url: { fieldType: 'string', defaultValue: 'http://gotenberg:3000' },
            endpoints: { fieldType: 'multiple', label: 'Endpoints', optional: true, items: { fieldType: 'document', fields: { path: { fieldType: 'string' } } } },
        }));
        const hid = (path: string) => settingsFieldHid(app._hid.toString(), path);

        expect(fields.url).toEqual({ _hid: hid('url'), type: 'field', bundle: app.bundle, name: 'url', label: 'url', fieldType: 'string', defaultValue: 'http://gotenberg:3000' });
        const items = fields.endpoints.items as Record<string, unknown>;
        expect(items).toMatchObject({ _hid: hid('endpoints.items'), name: 'endpoints', label: 'Endpoints', fieldType: 'document' });
        expect((items.fields as Record<string, unknown>).path).toMatchObject({ _hid: hid('endpoints.items.path'), name: 'path', label: 'path' });
        expect(fieldsOf(declare({ url: { fieldType: 'string' } })).url._hid).toBe(hid('url'));
        expect(new Set([hid('url'), settingsFieldHid('App.6ad000000000000000000001', 'url')]).size).toBe(2);
    });

    it('declares nothing without a block or without fields', () => {
        expect(declaredSettingsSchema(undefined, app)).toBeUndefined();
        expect(declaredSettingsSchema({ fields: {} }, app)).toBeUndefined();
    });

    it('refuses a field type, a key or a key name a setting cannot have, naming its path', () => {
        const refusal = (block: unknown) => {
            try {
                declaredSettingsSchema(block, app);
            } catch (e) {
                expect(e).toBeInstanceOf(AppError);
                expect(e).toMatchObject({ status: 'badData' });
                return (e as AppError).message;
            }
            return undefined;
        };

        expect(refusal({ fields: { secret: { fieldType: 'password' } } })).toBe('settings: secret: the field type must be one of string, number, boolean, enumeration, date, document, block, multiple');
        expect(refusal({ fields: { smtp: { fieldType: 'document', fields: { host: { fieldType: 'reference' } } } } })).toMatch(/^settings: smtp\.host: the field type must be one of/);
        expect(refusal({ fields: { url: { fieldType: 'string', sensitive: true } } })).toBe('settings: url: "sensitive" is not a key a setting takes');
        expect(refusal({ fields: { url: { fieldType: 'string', _hid: 'Field.6ad000000000000000000001' } } })).toBe('settings: url: "_hid" is not a key a setting takes');
        expect(refusal({ fields: { '1url': { fieldType: 'string' } } })).toBe('settings: 1url: a key is a letter, then letters, digits or "_"');
        expect(refusal({ fields: { smtp: { fieldType: 'document', fields: { 'a-b': { fieldType: 'string' } } } } })).toBe('settings: smtp.a-b: a key is a letter, then letters, digits or "_"');
        expect(refusal({ fields: { url: { fieldType: 'string' } }, environment: ['url'] })).toBe('settings: environment: it is not a key the settings take');
        expect(refusal({ fields: [] })).toBe('settings: fields: the settings need their fields as a mapping');
    });

    it('refuses an enumeration without choices and a definition its field class refuses, naming its path', () => {
        const refusal = (fields: Record<string, unknown>) => {
            try {
                declare(fields);
            } catch (e) {
                return (e as AppError).message;
            }
            return undefined;
        };

        expect(refusal({ mode: { fieldType: 'enumeration' } })).toBe('settings: mode: an enumeration needs its choices as "items"');
        expect(refusal({ smtp: { fieldType: 'document', fields: { tls: { fieldType: 'boolean', defaultValue: 'yes' } } } })).toBe('settings: smtp.tls: "Default Value" must be a boolean');
        expect(refusal({ hosts: { fieldType: 'multiple', defaultValue: 'a', items: { fieldType: 'string' } } })).toBe('settings: hosts: "defaultValue" must be an array');
        expect(refusal({ hosts: { fieldType: 'multiple' } })).toBe('settings: hosts.items: it is not a field definition');
        expect(refusal({ smtp: { fieldType: 'document', fields: {} } })).toMatch(/^settings: smtp: "fields" must have at least 1 key/);
    });

    describe('putSettingsSchemaInForce', () => {
        let service: AppService;
        let writeApp: jest.Mock<(app: App, patch: AppRecordPatch) => Promise<App>>;

        beforeEach(() => {
            writeApp = jest.fn(async (written: App) => written);
            service = { requireAppById: () => app, writeApp } as unknown as AppService;
        });

        it('writes a changed schema, clears it with null when the block is gone, and writes nothing when unchanged', async () => {
            const declared = declare({ url: { fieldType: 'string' } });

            await putSettingsSchemaInForce(service, app._hid.toString(), declared);
            expect(writeApp).toHaveBeenLastCalledWith(app, { settingsSchema: declared });

            app = new AppSchema().build({ ...app.values, settingsSchema: declared });
            await putSettingsSchemaInForce(service, app._hid.toString(), declare({ url: { fieldType: 'string' } }));
            expect(writeApp).toHaveBeenCalledTimes(1);

            await putSettingsSchemaInForce(service, app._hid.toString(), undefined);
            expect(writeApp).toHaveBeenLastCalledWith(app, { settingsSchema: null });
        });
    });
});
