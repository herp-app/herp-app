import { jest } from '@jest/globals';
import type { IAppSettingsSchema } from 'herp-types';
import nconf from 'nconf';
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
 * the setting's path; a secret setting is taken for an app the core runs, and for an app it does not
 * run only while the server config sets `secrets.externalApps`; it is refused inside a list, inside
 * a block and with a default; a new schema that turns a secret
 * setting of the schema in force into another type is refused; and the write that puts a schema in force clears
 * it when the block is gone and writes nothing when it is unchanged.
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

        expect(refusal({ fields: { secret: { fieldType: 'password' } } })).toBe('settings: secret: the field type must be one of string, number, boolean, enumeration, date, document, block, multiple, secret');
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

    describe('secret settings', () => {
        /** An app the core runs: only such an app can have secret settings (decision H). */
        const managed = () => new AppSchema().build({ ...ConfigurationGenerator.apps.app(), managed: true });
        const refusal = (fields: Record<string, unknown>, owner: App) => {
            try {
                declaredSettingsSchema({ fields }, owner);
            } catch (e) {
                expect(e).toMatchObject({ status: 'badData' });
                return (e as AppError).message;
            }
            return undefined;
        };

        it('takes a secret for an app the core runs, at the top and inside a document', () => {
            const owner = managed();
            const fields = fieldsOf(declaredSettingsSchema({
                fields: {
                    password: { fieldType: 'secret', label: 'SMB password', optional: true },
                    smb: { fieldType: 'document', optional: true, fields: { user: { fieldType: 'string' }, password: { fieldType: 'secret' } } },
                },
            }, owner));

            expect(fields.password).toEqual({
                _hid: settingsFieldHid(owner._hid.toString(), 'password'), type: 'field', bundle: owner.bundle, name: 'password', label: 'SMB password', fieldType: 'secret', optional: true,
            });
            expect((fields.smb.fields as Record<string, Record<string, unknown>>).password).toMatchObject({ fieldType: 'secret', name: 'password' });
        });

        it('refuses a secret for an app the core does not run, because anyone can register such an app, and names the switch', () => {
            const reason = 'only an app the core runs (a managed app) can have secret settings, unless the server config sets secrets.externalApps to true';
            expect(refusal({ password: { fieldType: 'secret' } }, app)).toBe(`settings: password: ${reason}`);
            expect(refusal({ smb: { fieldType: 'document', fields: { password: { fieldType: 'secret' } } } }, app)).toBe(`settings: smb.password: ${reason}`);
        });

        it('takes a secret for an app the core does not run while the server config sets secrets.externalApps', () => {
            try {
                nconf.set('secrets', { externalApps: true });
                const fields = fieldsOf(declare({ smb: { fieldType: 'document', fields: { password: { fieldType: 'secret' } } } }));
                expect((fields.smb.fields as Record<string, Record<string, unknown>>).password).toMatchObject({ fieldType: 'secret', name: 'password' });
                // The other rules stay.
                expect(refusal({ list: { fieldType: 'multiple', items: { fieldType: 'secret' } } }, app)).toBe('settings: list.items: a secret cannot be part of a list');
            } finally {
                nconf.set('secrets', undefined);
            }
        });

        it('refuses a secret inside a list and a secret with a default', () => {
            const owner = managed();
            expect(refusal({ shares: { fieldType: 'multiple', items: { fieldType: 'secret' } } }, owner)).toBe('settings: shares.items: a secret cannot be part of a list');
            expect(refusal({ shares: { fieldType: 'multiple', items: { fieldType: 'document', fields: { password: { fieldType: 'secret' } } } } }, owner))
                .toBe('settings: shares.items.password: a secret cannot be part of a list');
            expect(refusal({ password: { fieldType: 'secret', defaultValue: 'hunter2' } }, owner)).toMatch(/^settings: password: /);
            expect(refusal({ password: { fieldType: 'secret', defaultValue: 'hunter2' } }, owner)).not.toContain('hunter2');
        });

        // A block value holds one branch only. A secret of another branch would stay in the store and still reach the app.
        it('refuses a secret inside a block, also deeper in a document of a branch', () => {
            const owner = managed();
            expect(refusal({ auth: { fieldType: 'block', fields: { password: { fieldType: 'secret' }, token: { fieldType: 'string' } } } }, owner))
                .toBe('settings: auth.password: a secret cannot be part of a block');
            expect(refusal({ auth: { fieldType: 'block', fields: { smb: { fieldType: 'document', fields: { password: { fieldType: 'secret' } } } } } }, owner))
                .toBe('settings: auth.smb.password: a secret cannot be part of a block');
        });

        // Decision I: once a secret, always a secret. Else the admin would type the value into the yml in git.
        it('refuses a schema that turns a secret setting of the schema in force into another type, and takes the rest', () => {
            const before = managed();
            const inForce = new AppSchema().build({
                ...before.values,
                settingsSchema: declaredSettingsSchema({
                    fields: {
                        password: { fieldType: 'secret', optional: true },
                        smb: { fieldType: 'document', optional: true, fields: { user: { fieldType: 'string' }, password: { fieldType: 'secret' } } },
                    },
                }, before),
            });

            expect(refusal({ password: { fieldType: 'string', optional: true } }, inForce)).toBe('settings: password: it is a secret now, and a secret setting stays a secret');
            expect(refusal({ smb: { fieldType: 'document', optional: true, fields: { password: { fieldType: 'string' } } } }, inForce))
                .toBe('settings: smb.password: it is a secret now, and a secret setting stays a secret');
            expect(refusal({ password: { fieldType: 'secret', label: 'Password' }, share: { fieldType: 'string' } }, inForce)).toBeUndefined();
            // A secret setting the new schema drops is not refused: the app no longer asks for it.
            expect(refusal({ share: { fieldType: 'string' } }, inForce)).toBeUndefined();
        });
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
