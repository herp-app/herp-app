import type { ISchemaValidationOptions } from "../../schemas/ISchema.js";
import type { IValues } from '../../fields/BaseCollection.js';
import Schema from '../../schemas/Schema.js';
import FieldService from '../../fields/FieldService.js';
import SystemConfigurationService from '../../configurations/SystemConfigurationService.js';
import LayoutEmbedded from './LayoutEmbedded.js';
import type { ILayoutEmbedded } from './LayoutEmbedded.js';
import FieldBlock from '../../fields/fields/FieldBlock.js';
import { FEATURE_KEY } from "herp-types";

/**
 * @file The schema of an embedded layout configuration. Its build passes the validation options on (e.g. a build
 * without defaults for a configuration's save-back).
 *
 * `feature` is the protected system field right after `bundle`. It names the feature of its bundle
 * the embedded layout belongs to, and a document of the core holds no such key. A load keeps the
 * key, and an update never changes a stored value.
 */

/**
 * A Schema that handles Layouts Embed
 *
 * @export
 * @class ServiceSchema
 * @extends {Schema}
 */
export default class LayoutEmbeddedSchema extends Schema {
    constructor() {
        super('LayoutEmbedded');

        this.setField("type", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "type")));
        this.setField("bundle", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "bundle")));
        this.setField(FEATURE_KEY, FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", FEATURE_KEY)));
        this.setField("name", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "name")));
        this.setField("label", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "label")));
        this.setField("description", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "description")));

        this.setField(
            'embeddedType',
            new FieldBlock({
                type: 'field',
                fieldType: 'block',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'embeddedType',
                label: 'Type',
                description: 'Type of the embedded content',
                fields: {
                    app: {
                        type: 'field',
                        fieldType: 'document',
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        name: 'embeddedTypeApp',
                        label: 'Embedded App',
                        description: 'Content provided by an app',
                        fields: {
                            app: {
                                type: 'field',
                                fieldType: 'reference',
                                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                name: 'app',
                                label: 'App',
                                reference: {
                                    type: "App",
                                }
                            },
                            endpoint: {
                                type: 'field',
                                fieldType: 'string',
                                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                name: 'endpoint',
                                label: 'Endpoint',
                                description: 'The endpoint of the embedded content on the app without the host or ip address',
                            }
                        }
                    },
                    custom: {
                        type: 'field',
                        fieldType: 'document',
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        name: 'embeddedTypeCustom',
                        label: 'Custom Embedded Content',
                        description: 'Embeds content from a custom url',
                        fields: {
                            url: {
                                type: 'field',
                                fieldType: 'string',
                                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                name: 'url',
                                label: 'URL',
                                description: 'Hostname and path of the embedded content',
                            }
                        }
                    },
                }
            }),
        );
    }

    /**
     *  Builds an Menu instance containing this schema and the given data
     *
     * @param {IValues} data
     * @return {*}  {Menu}
     * @memberof MenuSchema
     */
    build(data: ILayoutEmbedded, dataBeforeUpdate?: IValues, options?: ISchemaValidationOptions): LayoutEmbedded {
        const fieldsValues = super.build(data, dataBeforeUpdate, options);
        return new LayoutEmbedded(fieldsValues.values as ILayoutEmbedded, this);
    }
}
