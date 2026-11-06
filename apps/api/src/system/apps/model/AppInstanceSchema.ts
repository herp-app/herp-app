import type { IValues } from '../../fields/BaseCollection.js';
import type { ISchemaValidationOptions } from '../../schemas/ISchema.js';
import type { IAppInstance } from './appInstance.js';
import BaseCollection from '../../fields/BaseCollection.js';
import Schema from '../../schemas/Schema.js';
import FieldService from '../../fields/FieldService.js';
import SystemConfigurationService from '../../configurations/SystemConfigurationService.js';
import { getFieldInstance } from '../../fields/fields/index.js';
import AppSchema from './AppSchema.js';
import { APP_INSTANCE_FIELDS } from './appInstance.js';

/**
 * @file The schema of an app's instance document (`system/apps/<name>.appInstance.yml`): where this
 * installation runs the app, under the app record's identifiers, the app it belongs to and the hid
 * derived from that app's hid (appOwnedHid) — never generated. The installation fields are the ones
 * AppSchema defines for the record (APP_INSTANCE_FIELDS), taken over from it so both always agree.
 * Resolvable by server code only (`Resolver.resolveServer`); nothing reads the yml through it — the
 * instance is built from the loaded app record on demand (AppService.getAppInstanceByHid).
 */

const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

/** An app's instance document as a BaseCollection. */
export class AppInstance extends BaseCollection {

    declare protected _schema: AppInstanceSchema;
    declare protected _values: IAppInstance;
    public get values(): IAppInstance {
        return this._values;
    }
}


export default class AppInstanceSchema extends Schema {

    constructor() {
        super('AppInstance', { generateHid: false });

        const sysConf = SystemConfigurationService.getInstance();
        this.setField('type', FieldService.getInstance().getFieldById(sysConf.getHid('field', 'system', 'type')));
        this.setField('bundle', FieldService.getInstance().getFieldById(sysConf.getHid('field', 'system', 'bundle')));
        this.setField('name', FieldService.getInstance().getFieldById(sysConf.getHid('field', 'system', 'name')));
        this.setField('app', getFieldInstance({
            type: 'field', bundle: BUNDLE, fieldType: 'reference', name: 'app', label: 'App',
            description: 'The app this installation runs', reference: { type: 'App' },
        }));

        const record = new AppSchema();
        for (const key of APP_INSTANCE_FIELDS) {
            this.setField(key, getFieldInstance(record.fields[key].getDefinition()));
        }

        this.setField('deleted', getFieldInstance({
            type: 'field', bundle: BUNDLE, fieldType: 'boolean', name: 'deleted', label: 'Deleted',
            description: 'Soft-deleted with its app record', optional: true,
        }));
    }

    build(data: IValues, dataBeforeUpdate?: IValues, options?: ISchemaValidationOptions): AppInstance {
        const built = super.build(data, dataBeforeUpdate, options);
        return new AppInstance(built.values as IAppInstance, this);
    }
}
