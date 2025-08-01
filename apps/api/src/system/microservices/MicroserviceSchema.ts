import { IValues } from '../fields/BaseCollection';
import Schema from '../schemas/Schema';
import FieldString from '../fields/fields/FieldString';
import FieldBoolean from '../fields/fields/FieldBoolean';
import Microservice, { IMicroservice } from './Microservice';
import FieldService from '../fields/FieldService';
import SystemConfigurationService from '../configurations/SystemConfigurationService';
import FieldMultiple from '../fields/fields/FieldMultiple';
import FieldNumber from '../fields/fields/FieldNumber';

/**
 * A Schema that handles Microservice
 *
 * @export
 * @class ServiceSchema
 * @extends {Schema}
 */
export default class MicroserviceSchema extends Schema {
    constructor() {
        super('Microservice');

        this.setField("type", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "type")));
        this.setField("bundle", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "bundle")));
        this.setField("name", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "name")));
        this.setField("label", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "label")));
        this.setField("description", FieldService.getInstance().getFieldById(SystemConfigurationService.getInstance().getHid("field", "system", "description")));

        this.setField(
            'host',
            new FieldString({
                type: 'field',
                fieldType: 'string',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'host',
                label: 'Host',
                description: 'Hostname and path to the services endpoints',
            }),
        );


        this.setField(
            'port',
            new FieldNumber({
                type: 'field',
                fieldType: 'number',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'port',
                label: 'Port',
                description: 'Port to the microservices webserver',
            }),
        );

        this.setField(
            'frontendURI',
            new FieldString({
                type: 'field',
                fieldType: 'string',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'frontendURI',
                label: 'URI for the frontend',
                description: 'Hostname and path for the ui to reach the microservice when different to host uri',
                optional: true,
            }),
        );

        this.setField(
            'installationChecksum',
            new FieldString({
                type: 'field',
                fieldType: 'string',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'installationChecksum',
                label: 'Installation Checksum',
                description: 'A Number that is generated on getInstallInfo request of the service and will be used to check if the final installation process is the same',
                optional: true,
            }),
        );

        this.setField(
            'installed',
            new FieldBoolean({
                type: 'field',
                fieldType: 'boolean',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'installed',
                label: 'Installed',
                description: 'Indicates if the service is installed and usable',
                optional: true,
            }),
        );

        this.setField(
            'version',
            new FieldString({
                type: 'field',
                fieldType: 'string',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'version',
                label: 'Version',
                description: 'Installed version of the service',
            }),
        );


        this.setField(
            'endpoints',
            new FieldMultiple({
                type: 'field',
                fieldType: 'multiple',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'endpoints',
                label: 'Endpoints',
                description: 'Available endpoints of this service',
                options: {
                    _hid: "",
                    min: 1,
                },
                items: {
                    type: 'field',
                    fieldType: 'document',
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    name: 'endpoint',
                    label: 'Endpoint',
                    description: 'A single endpoint with input and output data structure',
                    fields: {
                        path: {
                            type: 'field',
                            fieldType: 'string',
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            name: 'path',
                            label: 'Path',
                            description: 'The path on the host to reach this endpoint',
                        },
                        timeout: {
                            type: 'field',
                            fieldType: 'number',
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            name: 'timeout',
                            label: 'timeout',
                            optional: true,
                            options: {
                                suffix: "ms",
                            }
                        },
                        configuration: {
                            type: "field",
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            name: 'configuration',
                            label: 'Endpoint Configuration',
                            fieldType: 'schema',
                            optional: true,
                        },
                        inputs: {
                            type: "field",
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            name: 'inputs',
                            label: 'Inputs',
                            fieldType: 'keyValue',
                            optional: true,
                            items: SystemConfigurationService.getInstance().getHid("field", "system", "inputOutputSchema"),
                        },
                        outputs: {
                            type: "field",
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            name: 'outputs',
                            label: 'Outputs',
                            fieldType: 'keyValue',
                            optional: true,
                            items: SystemConfigurationService.getInstance().getHid("field", "system", "inputOutputSchema"),
                        },
                    }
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
    build(data: IMicroservice, dataBeforeUpdate?: IValues): Microservice {
        const fieldsValues = super.build(data, dataBeforeUpdate);
        return new Microservice(fieldsValues.values as IMicroservice, this);
    }
}
