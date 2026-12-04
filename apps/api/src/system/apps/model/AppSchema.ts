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
import ValidationError, { ValidationErrorType } from '../../schemas/ValidationError.js';
import { isValidPaletteCommand, isValidPaletteWeight, isValidWidgetEntry } from 'herp-types/utils';

/**
 * @file The schema of an app record: identity and version, where this installation runs it
 * (host, port, container), the operator's decisions (installation, published ports, the grant to
 * act as the user), the endpoints it offers (tasks and workflow nodes with their field contracts,
 * entries of the search palette with the path of their panel bundle, their command and their weight
 * checked), the settings schema it declares, its block registration (the document types it renders),
 * and its sidecars (the consented spec, the choice and the containers of this installation). Next to
 * the consented sidecars it says whether the consented package ships features.
 */

/** The bundle of the system configuration. Every field of the app record belongs to it. */
const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/** The schema of an app record. The constructor adds the fields group by group, in the order of the written record. */
export default class AppSchema extends Schema {
    constructor() {
        super('App');

        this._addIdentityFields();
        this._addInstallationFields();
        this._addContainerFields();
        this._addSidecarFields();
        this._addSettingsAndEndpointFields();
    }

    /** What the app is and where its endpoints are: the system fields, host, port and the address of its frontend. */
    private _addIdentityFields(): void {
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
                bundle: BUNDLE,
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
                bundle: BUNDLE,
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
                bundle: BUNDLE,
                name: 'frontendURI',
                label: 'URI for the frontend',
                description: 'Hostname and path for the ui to reach the app when different to host uri',
                optional: true,
            }),
        );
    }

    /** The decisions of the operator: the consent, whether the app is installed and at which version, the grant to act as the user and the public api. */
    private _addInstallationFields(): void {
        this.setField(
            'installationChecksum',
            new FieldString({
                type: 'field',
                fieldType: 'string',
                bundle: BUNDLE,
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
                bundle: BUNDLE,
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
                bundle: BUNDLE,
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
                bundle: BUNDLE,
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
                bundle: BUNDLE,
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
                bundle: BUNDLE,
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
                bundle: BUNDLE,
                name: 'installedVersion',
                label: 'Installed version',
                description: 'Version the configuration is at — differs from the reported version while an update is pending',
                optional: true,
            }),
        );
    }

    /** Where and how this installation runs the app: whether the core runs it, its image, its icon, its published ports and its container. */
    private _addContainerFields(): void {
        this.setField(
            'managed',
            new FieldBoolean({
                type: 'field',
                fieldType: 'boolean',
                bundle: BUNDLE,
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
                bundle: BUNDLE,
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
                bundle: BUNDLE,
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
                bundle: BUNDLE,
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
                bundle: BUNDLE,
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
                bundle: BUNDLE,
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
                bundle: BUNDLE,
                name: 'publishedPorts',
                label: 'Published Ports',
                description: 'Ports of this app the operator publishes on the docker host — applied when the container is next created',
                optional: true,
                // A document, not a block: a mapping is container port AND host port together,
                // where a block would be an exclusive choice between them.
                items: {
                    type: 'field',
                    fieldType: 'document',
                    bundle: BUNDLE,
                    name: 'publishedPort',
                    label: 'Published Port',
                    description: 'One host→container port mapping',
                    fields: {
                        container: {
                            type: 'field',
                            fieldType: 'number',
                            bundle: BUNDLE,
                            name: 'container',
                            label: 'Container Port',
                            description: 'The port inside the container — one the app declares as ingress',
                        },
                        host: {
                            type: 'field',
                            fieldType: 'number',
                            bundle: BUNDLE,
                            name: 'host',
                            label: 'Host Port',
                            description: 'The port on the docker host it is published as',
                        },
                        bindAddress: {
                            type: 'field',
                            fieldType: 'string',
                            bundle: BUNDLE,
                            name: 'bindAddress',
                            label: 'Bind Address',
                            description: 'Host interface to bind to — empty means all of them',
                            optional: true,
                        },
                        protocol: {
                            type: 'field',
                            fieldType: 'string',
                            bundle: BUNDLE,
                            name: 'protocol',
                            label: 'Protocol',
                            description: 'tcp or udp — follows the app\'s ingress declaration',
                            optional: true,
                        },
                        sidecar: {
                            type: 'field',
                            fieldType: 'string',
                            bundle: BUNDLE,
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
                bundle: BUNDLE,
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
                bundle: BUNDLE,
                name: 'containerStatus',
                label: 'Container Status',
                description: 'Last observed container lifecycle state',
                optional: true,
            }),
        );
    }

    /** The sidecars: the consented block, whether the consented package ships features, the choice of this installation and the containers that run. */
    private _addSidecarFields(): void {
        // The sidecars and volumes the operator agreed to, from the consented package. Opaque like
        // the settings schema below: install and update replace them as a whole. A registration
        // can never claim them (registerApp forbids it).
        this.setField(
            'sidecars',
            new FieldUnknown({
                type: 'field',
                fieldType: 'unknown',
                bundle: BUNDLE,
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
                bundle: BUNDLE,
                name: 'volumes',
                label: 'Volumes',
                description: 'The named volumes of the app the operator agreed to at install or update',
                optional: true,
            }),
        );
        // Written only by the core, from the consented package at install and update, like the
        // sidecars. Absent counts as false. A registration can never claim it (registerApp forbids it).
        this.setField(
            'hasFeatures',
            new FieldBoolean({
                type: 'field',
                fieldType: 'boolean',
                bundle: BUNDLE,
                name: 'hasFeatures',
                label: 'Has features',
                description: 'Whether the package the operator agreed to at install or update ships at least one feature',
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
                bundle: BUNDLE,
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
                bundle: BUNDLE,
                name: 'sidecarContainers',
                label: 'Sidecar Containers',
                description: 'The sidecar containers this installation runs: name, container id and status. An optional sidecar that did not start has no container id and the status failed',
                optional: true,
            }),
        );
    }

    /** The settings schema the app declares, the endpoints it offers (its tasks, its workflow nodes with their field contracts and its palette entries) and its block registration. */
    private _addSettingsAndEndpointFields(): void {
        // The settings an app declares, as settings/settingsSchema.ts took them from its package —
        // opaque on purpose: a `schema` field would merge an update into the stored value, so a
        // setting the app dropped would never go. Here a write replaces it as a whole and `null`
        // clears it.
        this.setField(
            'settingsSchema',
            new FieldUnknown({
                type: 'field',
                fieldType: 'unknown',
                bundle: BUNDLE,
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
                bundle: BUNDLE,
                name: 'endpoints',
                label: 'Endpoints',
                description: 'Available endpoints of this app',
                optional: true,
                // The registration owns the endpoints: a new list replaces the stored one whole.
                // Merged by index, an endpoint would keep fields the new code dropped, or take them
                // from the endpoint that stood at its place before.
                options: { updateItems: 'replace' },
                items: {
                    type: 'field',
                    fieldType: 'block',
                    bundle: BUNDLE,
                    name: 'endpoint',
                    label: 'Endpoint',
                    description: 'A single endpoint for different purposes',
                    fields: {
                        task: {
                            type: 'field',
                            fieldType: 'document',
                            bundle: BUNDLE,
                            name: 'task',
                            label: 'Task',
                            description: 'Endpoint for a administrational task',
                            fields: {
                                name: {
                                    type: 'field',
                                    fieldType: 'string',
                                    bundle: BUNDLE,
                                    name: 'name',
                                    label: 'Name',
                                    description: 'Name of the task',
                                },
                                title: {
                                    type: 'field',
                                    fieldType: 'string',
                                    bundle: BUNDLE,
                                    name: 'title',
                                    label: 'Title',
                                    description: 'Title of the task',
                                },
                                path: {
                                    type: 'field',
                                    fieldType: 'string',
                                    bundle: BUNDLE,
                                    name: 'path',
                                    label: 'Endpoint path',
                                    description: 'Endpoint path of the app. Post to start, Get to request status, Delete to cancel task.',
                                },
                                confirmDialogTitle: {
                                    type: 'field',
                                    fieldType: 'string',
                                    bundle: BUNDLE,
                                    name: 'confirmDialogTitle',
                                    label: 'Confirm Dialog Title',
                                    description: 'If filled a dialog appears to confirm the task before running.',
                                    optional: true,
                                },
                                confirmDialogText: {
                                    type: 'field',
                                    fieldType: 'string',
                                    bundle: BUNDLE,
                                    name: 'confirmDialogText',
                                    label: 'Confirm Dialog Text',
                                    description: 'If filled a dialog appears to confirm the task before running.',
                                    optional: true,
                                },
                                confirmDialogButtonText: {
                                    type: 'field',
                                    fieldType: 'string',
                                    bundle: BUNDLE,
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
                            bundle: BUNDLE,
                            name: 'node',
                            label: 'Node',
                            description: 'Endpoint for a workflow node action',
                            fields: {
                                path: {
                                    type: 'field',
                                    fieldType: 'string',
                                    bundle: BUNDLE,
                                    name: 'path',
                                    label: 'Path',
                                    description: 'The path on the host to reach this endpoint',
                                },
                                label: {
                                    type: 'field',
                                    fieldType: 'string',
                                    bundle: BUNDLE,
                                    name: 'label',
                                    label: 'Label',
                                    description: 'Palette label of the workflow node',
                                    optional: true,
                                },
                                description: {
                                    type: 'field',
                                    fieldType: 'string',
                                    bundle: BUNDLE,
                                    name: 'description',
                                    label: 'Description',
                                    optional: true,
                                },
                                icon: {
                                    type: 'field',
                                    fieldType: 'string',
                                    bundle: BUNDLE,
                                    name: 'icon',
                                    label: 'Icon',
                                    description: 'Material icon name',
                                    optional: true,
                                },
                                timeout: {
                                    type: 'field',
                                    fieldType: 'number',
                                    bundle: BUNDLE,
                                    name: 'timeout',
                                    label: 'timeout',
                                    optional: true,
                                    options: {
                                        suffix: "ms",
                                    }
                                },
                                configuration: {
                                    type: "field",
                                    bundle: BUNDLE,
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
                                    bundle: BUNDLE,
                                    name: 'inputs',
                                    label: 'Inputs',
                                    description: 'Runtime input fields of the workflow node this endpoint provides',
                                    fieldType: 'schema',
                                    optional: true,
                                },
                                outputs: {
                                    type: "field",
                                    bundle: BUNDLE,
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
                                    bundle: BUNDLE,
                                    name: 'outputSchemaFrom',
                                    label: 'Output schema from',
                                    description: 'Outputs whose fields a schema setting of the node defines (output key → setting key)',
                                    fieldType: 'keyValue',
                                    optional: true,
                                    items: {
                                        type: 'field',
                                        bundle: BUNDLE,
                                        fieldType: 'string',
                                        name: 'configurationKey',
                                        label: 'Setting key',
                                    },
                                },
                            }
                        },
                        // An entry of the search palette that opens a panel of the app; the web
                        // loads the panel bundle at `/apps/<safeName>/ui/<entry>` (see build).
                        paletteEntry: {
                            type: 'field',
                            fieldType: 'document',
                            bundle: BUNDLE,
                            name: 'paletteEntry',
                            label: 'Palette entry',
                            description: 'An entry of the search palette that opens a panel of this app',
                            fields: {
                                name: {
                                    type: 'field',
                                    fieldType: 'string',
                                    bundle: BUNDLE,
                                    name: 'name',
                                    label: 'Name',
                                    description: 'Unique among the palette entries of the app',
                                },
                                label: {
                                    type: 'field',
                                    fieldType: 'string',
                                    bundle: BUNDLE,
                                    name: 'label',
                                    label: 'Label',
                                    description: 'What the palette lists before the typed text',
                                },
                                description: {
                                    type: 'field',
                                    fieldType: 'string',
                                    bundle: BUNDLE,
                                    name: 'description',
                                    label: 'Description',
                                    optional: true,
                                },
                                icon: {
                                    type: 'field',
                                    fieldType: 'string',
                                    bundle: BUNDLE,
                                    name: 'icon',
                                    label: 'Icon',
                                    description: 'Material icon name',
                                    optional: true,
                                },
                                entry: {
                                    type: 'field',
                                    fieldType: 'string',
                                    bundle: BUNDLE,
                                    name: 'entry',
                                    label: 'Entry',
                                    description: "Bundle path of the panel relative to the app's UI root, e.g. widgets/palette.js",
                                },
                                export: {
                                    type: 'field',
                                    fieldType: 'string',
                                    bundle: BUNDLE,
                                    name: 'export',
                                    label: 'Export',
                                    description: 'Name of the module export holding the panel component; default when empty',
                                    optional: true,
                                },
                                command: {
                                    type: 'field',
                                    fieldType: 'string',
                                    bundle: BUNDLE,
                                    name: 'command',
                                    label: 'Command',
                                    description: 'Short word the palette lists after a slash, e.g. note for /note',
                                    optional: true,
                                },
                                weight: {
                                    type: 'field',
                                    fieldType: 'number',
                                    bundle: BUNDLE,
                                    name: 'weight',
                                    label: 'Weight',
                                    description: 'Where the palette lists the entry, higher lists higher: 0 to 800, 500 when empty',
                                    optional: true,
                                },
                            },
                        },
                    }
                }
            }),
        );

        // The document types the app renders and their block types (herp-blocks). Opaque like the
        // settings schema: a registration replaces it as a whole, so a block type the app dropped
        // goes with it. Its shape is checked where it comes in (registerApp), not here.
        this.setField(
            'blocks',
            new FieldUnknown({
                type: 'field',
                fieldType: 'unknown',
                bundle: BUNDLE,
                name: 'blocks',
                label: 'Blocks',
                description: 'The document types this app renders and the block types they are made of',
                optional: true,
            }),
        );
    }


    /** Builds an App from the given values, checked against this schema. */
    build(data: IApp, dataBeforeUpdate?: IValues, options?: ISchemaValidationOptions): App {
        const fieldsValues = super.build(data, dataBeforeUpdate, options);
        const values = fieldsValues.values as IApp;
        this._checkPaletteEntries(values);
        return new App(values, this);
    }

    /**
     * Refuses a palette entry whose bundle path leaves the app's UI root, a command that is no short
     * lowercase word, a weight that is no whole number from 0 to 800, and two entries with the same
     * name or the same command. The path becomes the
     * tail of `/apps/<safeName>/ui/<entry>`, like the bundle of an app widget, and the name is half
     * of the id the web keeps an open panel under. Two apps may share a command.
     */
    private _checkPaletteEntries(values: IApp): void {
        const names = new Set<string>();
        const commands = new Set<string>();
        (values.endpoints ?? []).forEach((endpoint, index) => {
            const entry = endpoint.paletteEntry;
            if (!entry) {
                return;
            }
            if (!isValidWidgetEntry(String(entry.entry))) {
                throw new ValidationError({
                    path: ['endpoints', String(index), 'paletteEntry', 'entry'],
                    message: `Palette entry "${entry.name}": the entry "${String(entry.entry)}" must be a relative path inside the app's UI root (no leading slash, no ".." segment)`,
                    type: ValidationErrorType.general,
                    schemaName: this.name,
                });
            }
            if (names.has(entry.name)) {
                throw new ValidationError({
                    path: ['endpoints', String(index), 'paletteEntry', 'name'],
                    message: `The palette entry "${entry.name}" is declared twice`,
                    type: ValidationErrorType.general,
                    schemaName: this.name,
                });
            }
            names.add(entry.name);
            if (entry.weight !== undefined && entry.weight !== null && !isValidPaletteWeight(entry.weight)) {
                throw new ValidationError({
                    path: ['endpoints', String(index), 'paletteEntry', 'weight'],
                    message: `Palette entry "${entry.name}": the weight ${String(entry.weight)} must be a whole number from 0 to 800`,
                    type: ValidationErrorType.general,
                    schemaName: this.name,
                });
            }
            const command = entry.command;
            if (command === undefined || command === null || command === '') {
                return;
            }
            if (!isValidPaletteCommand(String(command))) {
                throw new ValidationError({
                    path: ['endpoints', String(index), 'paletteEntry', 'command'],
                    message: `Palette entry "${entry.name}": the command "${String(command)}" must be a short lowercase word (a letter, then letters, digits and "-", at most 24)`,
                    type: ValidationErrorType.general,
                    schemaName: this.name,
                });
            }
            if (commands.has(command)) {
                throw new ValidationError({
                    path: ['endpoints', String(index), 'paletteEntry', 'command'],
                    message: `The palette command "${command}" is used twice`,
                    type: ValidationErrorType.general,
                    schemaName: this.name,
                });
            }
            commands.add(command);
        });
    }
}
