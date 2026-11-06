import type { IAppManifestSettings } from 'herp-types';
import type { IValues } from '../../fields/BaseCollection.js';
import type App from '../model/App.js';
import ConfigurationGenerator from '../../../../test/ConfigurationGenerator.js';
import { setupApps } from '../../../../test/appsHarness.js';
import ValidationError from '../../schemas/ValidationError.js';
import { ValidationMode } from '../../schemas/ISchema.js';
import AppSchema from '../model/AppSchema.js';
import { appOwnedHid } from '../model/appOwnedHid.js';
import AppSettingsSchema, { AppSettings } from './AppSettingsSchema.js';
import { declaredSettingsSchema } from './settingsSchema.js';

/**
 * @file Specs for AppSettingsSchema: without an app's settings schema the values stay opaque (the
 * registered type's schema class); with one, `values` is a document of the app's settings, so a
 * create + strict build takes a full document and refuses an unknown key at any depth, and a
 * saveRead build fills the top-level defaults.
 */

const SETTINGS: IAppManifestSettings = {
    fields: {
        url: { fieldType: 'string', defaultValue: 'http://gotenberg:3000' },
        mode: { fieldType: 'enumeration', items: { fast: 'Fast', safe: 'Safe' }, defaultValue: 'safe' },
        timeout: { fieldType: 'number', optional: true },
        smtp: { fieldType: 'document', optional: true, fields: { host: { fieldType: 'string' }, port: { fieldType: 'number', optional: true } } },
        endpoints: { fieldType: 'multiple', optional: true, items: { fieldType: 'document', fields: { path: { fieldType: 'string' } } } },
        output: { fieldType: 'block', optional: true, fields: { pdf: { fieldType: 'string' }, png: { fieldType: 'number' } } },
    },
};

describe('AppSettingsSchema', () => {

    setupApps([]);

    let app: App;
    beforeEach(() => {
        app = new AppSchema().build(ConfigurationGenerator.apps.app());
    });
    const documentOf = (values: Record<string, unknown>): IValues =>
        ({ _hid: appOwnedHid('AppSettings', app._hid.toString()), type: 'appSettings', bundle: app.bundle.toString(), name: app.name, app: app._hid.toString(), values });
    const withSettings = () => new AppSettingsSchema(declaredSettingsSchema(SETTINGS, app));
    const create = { validationMode: ValidationMode.create, strict: true };

    it('without a settings schema builds a stored document exactly, whatever its values hold', () => {
        const schema = new AppSettingsSchema();
        const document = documentOf({ url: '{{config(pdf.url)}}', retries: 'not a number', nested: { deep: [1, { x: true }] } });

        expect(Object.keys(schema.fields)).toEqual(['_hid', 'type', 'bundle', 'name', 'app', 'values', 'deleted']);
        expect(schema.fields.values.getDefinition()).toMatchObject({ fieldType: 'unknown' });
        const built = schema.build(document);
        expect(built).toBeInstanceOf(AppSettings);
        expect(built.values).toStrictEqual(document);
    });

    it('builds a full document in create + strict, and refuses an unknown key at any depth — a list item included', () => {
        const values = { url: 'http://pdf:3000', mode: 'fast', timeout: 30, smtp: { host: 'mail', port: 25 }, endpoints: [{ path: '/a' }, { path: '/b' }], output: { pdf: 'a4' } };
        expect(withSettings().build(documentOf(values), undefined, create).values).toStrictEqual(documentOf(values));

        for (const extra of [{ extra: 1 }, { smtp: { host: 'mail', extra: 1 } }, { endpoints: [{ path: '/a' }, { path: '/b', extra: 1 }] }, { output: { pdf: 'a4', extra: 1 } }]) {
            const build = () => withSettings().build(documentOf(extra), undefined, create);
            expect(build).toThrow(ValidationError);
            expect(build).toThrow('This field is not valid for field [extra]');
        }
    });

    it('fills top-level defaults in saveRead from nothing stored', () => {
        expect(withSettings().build(documentOf({}), undefined, { validationMode: ValidationMode.saveRead }).values.values)
            .toStrictEqual({ url: 'http://gotenberg:3000', mode: 'safe' });
    });
});
