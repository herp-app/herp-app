import type { IAppSettingsDocument, IAppSettingsSchema } from 'herp-types';
import type { IValues } from '../../fields/BaseCollection.js';
import type { ISchema, ISchemaValidationOptions } from '../../schemas/ISchema.js';
import BaseCollection from '../../fields/BaseCollection.js';
import Schema from '../../schemas/Schema.js';
import FieldService from '../../fields/FieldService.js';
import SystemConfigurationService from '../../configurations/SystemConfigurationService.js';
import { getFieldInstance } from '../../fields/fields/index.js';

/**
 * @file The schema of an app's settings document (`system/apps/<name>.appSettings.yml`): the app
 * record's identifiers, the app it belongs to, its hid (derived from the app's by the caller, never
 * generated), the values and the soft delete. Built with the app's settings schema, `values` is a
 * document of the app's settings, so one build checks, fills and strips the whole document; built
 * without one (the registered type's schema class), `values` stays opaque.
 */

const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

/** An app's settings document as a BaseCollection. */
export class AppSettings extends BaseCollection {

    declare protected _schema: AppSettingsSchema;
    declare protected _values: IAppSettingsDocument & IValues;
    public get values(): IAppSettingsDocument & IValues {
        return this._values;
    }
}


export default class AppSettingsSchema extends Schema {

    constructor(settings?: IAppSettingsSchema) {
        super('AppSettings', { generateHid: false });

        const sysConf = SystemConfigurationService.getInstance();
        this.setField('type', FieldService.getInstance().getFieldById(sysConf.getHid('field', 'system', 'type')));
        this.setField('bundle', FieldService.getInstance().getFieldById(sysConf.getHid('field', 'system', 'bundle')));
        this.setField('name', FieldService.getInstance().getFieldById(sysConf.getHid('field', 'system', 'name')));
        this.setField('app', getFieldInstance({
            type: 'field', bundle: BUNDLE, fieldType: 'reference', name: 'app', label: 'App',
            description: 'The app these settings belong to', reference: { type: 'App' },
        }));
        const values = { type: 'field', bundle: BUNDLE, name: 'values', label: 'Values', description: 'The values by setting key' } as const;
        this.setField('values', settings
            ? getFieldInstance({ ...values, fieldType: 'document', optional: true, fields: settings.fields as unknown as ISchema })
            : getFieldInstance({ ...values, fieldType: 'unknown' }));
        this.setField('deleted', getFieldInstance({
            type: 'field', bundle: BUNDLE, fieldType: 'boolean', name: 'deleted', label: 'Deleted',
            description: 'Soft-deleted with its app record', optional: true,
        }));
    }

    build(data: IValues, dataBeforeUpdate?: IValues, options?: ISchemaValidationOptions): AppSettings {
        const built = super.build(data, dataBeforeUpdate, options);
        return new AppSettings(built.values as IAppSettingsDocument & IValues, this);
    }
}
