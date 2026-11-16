import type { ISchemaValidationOptions } from "../../schemas/ISchema.js";
import type { IValues } from '../../fields/BaseCollection.js';
import type { IApp } from './App.js';
import Schema from '../../schemas/Schema.js';
import FieldString from '../../fields/fields/FieldString.js';
import FieldBoolean from '../../fields/fields/FieldBoolean.js';
import App from './App.js';
import FieldService from '../../fields/FieldService.js';
import SystemConfigurationService from '../../configurations/SystemConfigurationService.js';
import FieldMultiple from '../../fields/fields/FieldMultiple.js';
import FieldNumber from '../../fields/fields/FieldNumber.js';
import FieldAsset from '../../fields/fields/FieldAsset.js';
import FieldUnknown from '../../fields/fields/FieldUnknown.js';
import { IMAGE_ASSET_TYPE } from '../../assetTypes/AssetTypeSystemConfigurations.js';

/**
 * @file The schema of an app record: identity and version, where this installation runs it
 * (host, port, container), the operator's decisions (installation, published ports, the grant to
 * act as the user), the endpoints it offers (tasks and workflow nodes with their field contracts),
 * the settings schema it declares, and its sidecars (the consented spec, the choice and the
 * containers of this installation).
 */

/**
 * A Schema that handles App
 *
 * @export
 * @class ServiceSchema
 * @extends {Schema}
 */
export default class AppSchema extends Schema {
    constructor() {
        super('App');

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
                description: 'Hostname and path to the apps endpoints',
                // Installation-local (see appInstance.ts): a record pulled into an environment
                // that has no instance for it yet must still load, so the app can register.
                optional: true,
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
                description: 'Port to the apps webserver',
                optional: true,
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
                description: 'Hostname and path for the ui to reach the app when different to host uri',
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
                description: 'A Number that is generated on getInstallInfo request of the app and will be used to check if the final installation process is the same',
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
                description: 'Indicates if the app is installed and usable',
                optional: true,
            }),
        );

        // Written only by the core, from the consented package at install and update; a
        // registration can never claim it (registerApp forbids it).
        this.setField(
            'actAsUser',
            new FieldBoolean({
                type: 'field',
                fieldType: 'boolean',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'actAsUser',
                label: 'Acts as user',
                description: 'The operator granted the manifest\'s actAsUser at install or update: the app may act as the user it works for',
                optional: true,
            }),
        );

        // Written only by the core, from the consented package (and later the administrator's choice);
        // a registration can never claim it (registerApp forbids it).
        this.setField(
            'publicApiPrefix',
            new FieldString({
                type: 'field',
                fieldType: 'string',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'publicApiPrefix',
                label: 'Public api prefix',
                description: 'The operator granted the manifest\'s public api: the app is reachable through herp Cloud under <slug>.cloud.herp.app/<prefix>/',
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
                description: 'Version the running container reports',
            }),
        );


        this.setField(
            'updateChecksum',
            new FieldString({
                type: 'field',
                fieldType: 'string',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'updateChecksum',
                label: 'Update checksum',
                description: 'Manifest of a pending update, armed when it was reviewed',
                optional: true,
            }),
        );


        this.setField(
            'installedVersion',
            new FieldString({
                type: 'field',
                fieldType: 'string',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'installedVersion',
                label: 'Installed version',
                description: 'Version the configuration is at — differs from the reported version while an update is pending',
                optional: true,
            }),
        );


        this.setField(
            'managed',
            new FieldBoolean({
                type: 'field',
                fieldType: 'boolean',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'managed',
                label: 'Managed',
                description: 'Whether the core runs and manages this app\'s container itself (Docker-managed) rather than it being an external/dev self-registered app',
                optional: true,
            }),
        );

        this.setField(
            'alias',
            new FieldString({
                type: 'field',
                fieldType: 'string',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'alias',
                label: 'Container Alias',
                description: 'Name the managed container runs under: container name, network alias and config folder — assigned by the core at add time',
                optional: true,
            }),
        );

        this.setField(
            'image',
            new FieldString({
                type: 'field',
                fieldType: 'string',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'image',
                label: 'Container Image',
                description: 'Image reference incl. tag or digest the managed container runs',
                optional: true,
            }),
        );

        this.setField(
            'pullSource',
            new FieldString({
                type: 'field',
                fieldType: 'string',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'pullSource',
                label: 'Pull Source',
                description: 'Optional registry or pull server the image is fetched from',
                optional: true,
            }),
        );

        this.setField(
            'configurationPath',
            new FieldString({
                type: 'field',
                fieldType: 'string',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'configurationPath',
                label: 'Configuration Path',
                description: 'Path inside the container the app keeps its own configuration in, read from its manifest',
                optional: true,
            }),
        );

        // Typed as the asset it is, not as the string that holds it: the same asset also sits in the
        // app user's `avatar`, which is an Image slot too, and one of the two being a plain
        // string was the only reason the pair could ever drift apart.
        this.setField(
            'icon',
            new FieldAsset({
                type: 'field',
                fieldType: 'asset',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'icon',
                label: 'Icon',
                description: 'Icon of the app — written by the core at install, refreshed by updates',
                optional: true,
                assetType: IMAGE_ASSET_TYPE,
            }),
        );

        // The operator's answer to what the manifest asks for under `ingress`. Nothing here comes
        // from the app: it names the listener, the operator names the host port and interface.
        this.setField(
            'publishedPorts',
            new FieldMultiple({
                type: 'field',
                fieldType: 'multiple',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'publishedPorts',
                label: 'Published Ports',
                description: 'Ports of this app the operator publishes on the docker host — applied when the container is next created',
                optional: true,
                // A document, not a block: a mapping is container port AND host port together,
                // where a block would be an exclusive choice between them.
                items: {
                    type: 'field',
                    fieldType: 'document',
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    name: 'publishedPort',
                    label: 'Published Port',
                    description: 'One host→container port mapping',
                    fields: {
                        container: {
                            type: 'field',
                            fieldType: 'number',
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            name: 'container',
                            label: 'Container Port',
                            description: 'The port inside the container — one the app declares as ingress',
                        },
                        host: {
                            type: 'field',
                            fieldType: 'number',
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            name: 'host',
                            label: 'Host Port',
                            description: 'The port on the docker host it is published as',
                        },
                        bindAddress: {
                            type: 'field',
                            fieldType: 'string',
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            name: 'bindAddress',
                            label: 'Bind Address',
                            description: 'Host interface to bind to — empty means all of them',
                            optional: true,
                        },
                        protocol: {
                            type: 'field',
                            fieldType: 'string',
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            name: 'protocol',
                            label: 'Protocol',
                            description: 'tcp or udp — follows the app\'s ingress declaration',
                            optional: true,
                        },
                        sidecar: {
                            type: 'field',
                            fieldType: 'string',
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            name: 'sidecar',
                            label: 'Sidecar',
                            description: 'The sidecar this port belongs to — empty means the app container',
                            optional: true,
                        },
                    },
                },
            }),
        );

        this.setField(
            'containerId',
            new FieldString({
                type: 'field',
                fieldType: 'string',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'containerId',
                label: 'Container ID',
                description: 'Runtime-assigned container id the core steers for start/stop/restart',
                optional: true,
            }),
        );

        this.setField(
            'containerStatus',
            new FieldString({
                type: 'field',
                fieldType: 'string',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'containerStatus',
                label: 'Container Status',
                description: 'Last observed container lifecycle state',
                optional: true,
            }),
        );

        // The sidecars and volumes the operator agreed to, from the consented package. Opaque like
        // the settings schema below: install and update replace them as a whole. A registration
        // can never claim them (registerApp forbids it).
        this.setField(
            'sidecars',
            new FieldUnknown({
                type: 'field',
                fieldType: 'unknown',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'sidecars',
                label: 'Sidecars',
                description: 'The helper containers of the app the operator agreed to at install or update',
                optional: true,
            }),
        );
        this.setField(
            'volumes',
            new FieldUnknown({
                type: 'field',
                fieldType: 'unknown',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'volumes',
                label: 'Volumes',
                description: 'The named volumes of the app the operator agreed to at install or update',
                optional: true,
            }),
        );
        // Installation-local (see appInstance.ts): which optional sidecars run here, and the
        // sidecar containers that run.
        this.setField(
            'sidecarsEnabled',
            new FieldUnknown({
                type: 'field',
                fieldType: 'unknown',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'sidecarsEnabled',
                label: 'Sidecars Enabled',
                description: 'The choice for the optional sidecars, by name — a sidecar without an entry follows its default',
                optional: true,
            }),
        );
        this.setField(
            'sidecarContainers',
            new FieldUnknown({
                type: 'field',
                fieldType: 'unknown',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'sidecarContainers',
                label: 'Sidecar Containers',
                description: 'The sidecar containers this installation runs: name, container id and status. An optional sidecar that did not start has no container id and the status failed',
                optional: true,
            }),
        );

        // The settings an app declares, as settings/settingsSchema.ts took them from its package —
        // opaque on purpose: a `schema` field would merge an update into the stored value, so a
        // setting the app dropped would never go. Here a write replaces it as a whole and `null`
        // clears it.
        this.setField(
            'settingsSchema',
            new FieldUnknown({
                type: 'field',
                fieldType: 'unknown',
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: 'settingsSchema',
                label: 'Settings Schema',
                description: 'The settings this app declares in its manifest; the values live in its settings document',
                optional: true,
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
                description: 'Available endpoints of this app',
                optional: true,
                items: {
                    type: 'field',
                    fieldType: 'block',
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    name: 'endpoint',
                    label: 'Endpoint',
                    description: 'A single endpoint for different purposes',
                    fields: {
                        task: {
                            type: 'field',
                            fieldType: 'document',
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            name: 'task',
                            label: 'Task',
                            description: 'Endpoint for a administrational task',
                            fields: {
                                name: {
                                    type: 'field',
                                    fieldType: 'string',
                                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                    name: 'name',
                                    label: 'Name',
                                    description: 'Name of the task',
                                },
                                title: {
                                    type: 'field',
                                    fieldType: 'string',
                                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                    name: 'title',
                                    label: 'Title',
                                    description: 'Title of the task',
                                },
                                path: {
                                    type: 'field',
                                    fieldType: 'string',
                                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                    name: 'path',
                                    label: 'Endpoint path',
                                    description: 'Endpoint path of the app. Post to start, Get to request status, Delete to cancel task.',
                                },
                                confirmDialogTitle: {
                                    type: 'field',
                                    fieldType: 'string',
                                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                    name: 'confirmDialogTitle',
                                    label: 'Confirm Dialog Title',
                                    description: 'If filled a dialog appears to confirm the task before running.',
                                    optional: true,
                                },
                                confirmDialogText: {
                                    type: 'field',
                                    fieldType: 'string',
                                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                    name: 'confirmDialogText',
                                    label: 'Confirm Dialog Text',
                                    description: 'If filled a dialog appears to confirm the task before running.',
                                    optional: true,
                                },
                                confirmDialogButtonText: {
                                    type: 'field',
                                    fieldType: 'string',
                                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                    name: 'confirmDialogButtonText',
                                    label: 'Confirm Dialog Button Text',
                                    description: 'Only necessary when title or text is filled. This is the text of the confirm button.',
                                    optional: true,
                                },   
                            }
                        },
                        node: {
                            type: 'field',
                            fieldType: 'document',
                            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                            name: 'node',
                            label: 'Node',
                            description: 'Endpoint for a workflow node action',
                            fields: {
                                path: {
                                    type: 'field',
                                    fieldType: 'string',
                                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                    name: 'path',
                                    label: 'Path',
                                    description: 'The path on the host to reach this endpoint',
                                },
                                label: {
                                    type: 'field',
                                    fieldType: 'string',
                                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                    name: 'label',
                                    label: 'Label',
                                    description: 'Palette label of the workflow node',
                                    optional: true,
                                },
                                description: {
                                    type: 'field',
                                    fieldType: 'string',
                                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                    name: 'description',
                                    label: 'Description',
                                    optional: true,
                                },
                                icon: {
                                    type: 'field',
                                    fieldType: 'string',
                                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                    name: 'icon',
                                    label: 'Icon',
                                    description: 'Material icon name',
                                    optional: true,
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
                                // Flat field-definition maps (input/output
                                // name → field definition), same shape as
                                // `configuration` — the workflow engine feeds
                                // them directly into the app node type's
                                // input/output schemas. The former keyValue-
                                // of-schema shape (per-port schemas) belonged
                                // to the removed legacy engine.
                                inputs: {
                                    type: "field",
                                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                    name: 'inputs',
                                    label: 'Inputs',
                                    description: 'Runtime input fields of the workflow node this endpoint provides',
                                    fieldType: 'schema',
                                    optional: true,
                                },
                                outputs: {
                                    type: "field",
                                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                    name: 'outputs',
                                    label: 'Outputs',
                                    description: 'Output fields the workflow node publishes to the job context',
                                    fieldType: 'schema',
                                    optional: true,
                                },
                                // Output key → key of a `schema` setting in
                                // `configuration`: the designer types that
                                // output with the configured fields.
                                outputSchemaFrom: {
                                    type: "field",
                                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                    name: 'outputSchemaFrom',
                                    label: 'Output schema from',
                                    description: 'Outputs whose fields a schema setting of the node defines (output key → setting key)',
                                    fieldType: 'keyValue',
                                    optional: true,
                                    items: {
                                        type: 'field',
                                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                                        fieldType: 'string',
                                        name: 'configurationKey',
                                        label: 'Setting key',
                                    },
                                },
                            }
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
    build(data: IApp, dataBeforeUpdate?: IValues, options?: ISchemaValidationOptions): App {
        const fieldsValues = super.build(data, dataBeforeUpdate, options);
        return new App(fieldsValues.values as IApp, this);
    }
}
