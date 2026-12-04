import type { IBundle } from "../bundles/Bundle.js";
import type { IEntity, IEntityPopulated } from "../entities/Entity.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { IFields } from "../fields/fields/index.js";
import type { IMenu } from "../menu/Menu.js";
import type { ITranslation } from "herp-types";
import { ADMIN_DASHBOARD_HID, FEATURE_KEY, fieldTypeOf, HOME_DASHBOARD_HID, HOME_MENU_HID, isHidOfType, SETUP_DASHBOARD_HID, SETUP_MENU_HID } from "herp-types";
import type { FieldPosition } from "../schemas/ISchema.js";
import fields from "../fields/fields/index.js";
import { BUNDLE_STICKY_INPUT_WIDGET, MACHINE_NAME_INPUT_WIDGET } from "../fields/systemFieldWidgets.js";

/**
 * @file The system configurations the core ships in code, such as the system bundle, its entities,
 * fields and menus, each with its protected fields. Other code can add more before boot. It finds a
 * configuration by type, bundle and name, and it tells if a hid belongs to one.
 */

type SystemConfiguration = {
    configuration: IValues | IFields | IEntity | IEntityPopulated | IBundle | IMenu | ITranslation;
    protectedFields: Array<FieldPosition>;
};

/**
 * Handles loading and writing of configurations
 *
 * @class ConfigurationService
 */
class SystemConfigurationService {
    private static instance: SystemConfigurationService;


    private _systemConfigurations: Array<SystemConfiguration> = [];
    private _externalConfigurations: Array<SystemConfiguration> = [];

    private constructor() {

        // All required system configurations goes here.

        // System Bundle
        this._systemConfigurations.push({
            configuration: {
                _hid: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "bundle",
                name: "system",
                label: "System Bundle",
                description: "Main functionality for herp",
                icon: "person",
            },
            protectedFields: [
                "type",
                "name",
            ]
        });


        // System Fields Field

        // Field Reference Field
        this._systemConfigurations.push({
            configuration: {
                _hid: "Field__referenceMultiple.603fa96c6b1f762929c58e60",
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "referenceMultiple",
                name: "field",
                label: "Field",
                description: "A Reference to an existing Field",
                references: [
                    ...fields.map(instance => ({type: fieldTypeOf(instance.fieldType)})),
                ]
            },
            protectedFields: []
        });


        // Deleted Field
        this._systemConfigurations.push({
            configuration: {
                _hid: "Field__boolean.60758af6c22ee9738dd0898f",
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: "deleted",
                fieldType: "boolean",
                label: "Deleted",
                optional: true,
            },
            protectedFields: [],
        });


        // Fields Object FieldName -> Field 
        this._systemConfigurations.push({
            configuration: {
                _hid: "Field__keyValue.603fa96c6b1f762929c58e62",
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "keyValue",
                name: "fields",
                label: "Fields",
                description: "Add fields to a document",
                items: "Field__referenceMultiple.603fa96c6b1f762929c58e60", // name: field
                optional: true,
            },
            protectedFields: []
        });

        // GENERAL FIELDS
        // bundle
        this._systemConfigurations.push({
            configuration: {
                _hid: "Field__reference.611cd68087bf126856c05a5d",
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "reference",
                name: "bundle",
                label: "Bundle",
                protected: true,
                reference: {
                    type: "Bundle",
                },
                defaultInputWidget: "FieldWidget.67ce1a01b3f4e7a1c0d5f010",
            },
            protectedFields: [],
        });

        this._systemConfigurations.push({
            configuration: BUNDLE_STICKY_INPUT_WIDGET,
            protectedFields: [
                "forField",
                "name",
                "widgetType",
            ],
        });

        // feature: the optional part of its bundle a document belongs to. No default and no input
        // widget. It is kept by hand in the yml or set by a delivery, so it is protected: a save
        // never changes it.
        this._systemConfigurations.push({
            configuration: {
                _hid: "Field__reference.6b0cb7e15bde0e73cde5740b",
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "reference",
                name: FEATURE_KEY,
                label: "Feature",
                description: "The feature of its bundle the document belongs to. Without it the document is part of the core of the bundle.",
                optional: true,
                protected: true,
                reference: {
                    type: "Feature",
                },
            },
            protectedFields: [],
        });
        
        // name (machine-readable identifier, auto-generated from label)
        this._systemConfigurations.push({
            configuration: {
                _hid: "Field__string.611cd68ff5e47a6879d9070e",
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "string",
                name: "name",
                label: "Name",
                protected: true,
                maxLength: 32,
                defaultInputWidget: "FieldWidget.67ce1a01b3f4e7a1c0d5e060",
            },
            protectedFields: [],
        });

        this._systemConfigurations.push({
            configuration: MACHINE_NAME_INPUT_WIDGET,
            protectedFields: [
                "forField",
                "name",
                "widgetType",
            ],
        });

        // type
        this._systemConfigurations.push({
            configuration: {
                _hid: "Field__string.611cd6db004a7a68c2c569b0",
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "string",
                name: "type",
                label: "Type",
                protected: true,
            },
            protectedFields: [],
        });
        
        // label
        const labelField = {
            configuration: {
                _hid: "Field__string.611cd71361556f68fb9b894d",
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "string",
                name: "label",
                label: "Label",
            },
            protectedFields: [],
        };
        this._systemConfigurations.push(labelField);
        
        // description
        const descriptionField = {
            configuration: {
                _hid: "Field__string.611cd7729f4658698208c2b7",
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "string",
                name: "description",
                label: "Description",
                optional: true,
                defaultInputWidget: "FieldWidget.61e680b6e654c2a409f51d2d",
            },
            protectedFields: [],
        };
        this._systemConfigurations.push(descriptionField);

        // Default Field Widgets
        const multiLineFieldWidget = {
            configuration: {
                _hid: "FieldWidget.61e680b6e654c2a409f51d2d",
                type: "fieldWidget",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: "descriptionWidget",
                label: "Description Widget",
                forField: "Field__string.611cd7729f4658698208c2b7",
                widgetType: "FieldWidgetType.61b9e2a62bc24cb4aa9440e7",
                configuration: {
                    autoResize: true,
                    maxRows: 10,
                }
            },
            protectedFields: [
                "forField",
                "name",
                "widgetType",
            ],
        };
        this._systemConfigurations.push(multiLineFieldWidget);

        // icon
        const iconField = {
            configuration: {
                _hid: "Field__string.67ce1a01b3f4e7a1c0d5e010",
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "string",
                name: "icon",
                label: "Icon",
                optional: true,
                defaultInputWidget: "FieldWidget.67ce1a01b3f4e7a1c0d5e020",
                defaultDisplayWidget: "FieldWidget.67ce1a01b3f4e7a1c0d5e021",
            },
            protectedFields: [],
        };
        this._systemConfigurations.push(iconField);

        const iconInputWidget = {
            configuration: {
                _hid: "FieldWidget.67ce1a01b3f4e7a1c0d5e020",
                type: "fieldWidget",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: "iconInputWidget",
                label: "Icon Input Widget",
                forField: "Field__string.67ce1a01b3f4e7a1c0d5e010",
                widgetType: "FieldWidgetType.67ce1a01b3f4e7a1c0d5e001",
                configuration: {},
            },
            protectedFields: [
                "forField",
                "name",
                "widgetType",
            ],
        };
        this._systemConfigurations.push(iconInputWidget);

        const iconDisplayWidget = {
            configuration: {
                _hid: "FieldWidget.67ce1a01b3f4e7a1c0d5e021",
                type: "fieldWidget",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: "iconDisplayWidget",
                label: "Icon Display Widget",
                forField: "Field__string.67ce1a01b3f4e7a1c0d5e010",
                widgetType: "FieldWidgetType.67ce1a01b3f4e7a1c0d5e002",
                configuration: {},
            },
            protectedFields: [
                "forField",
                "name",
                "widgetType",
            ],
        };
        this._systemConfigurations.push(iconDisplayWidget);

        // Field-selector input widget (system-only): picks a field key of a
        // referenced entity (sibling field given by configuration.entityField).
        const fieldSelectorInputWidget = {
            configuration: {
                _hid: "FieldWidget.6a27e00200000000000000d2",
                type: "fieldWidget",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: "fieldSelectorInputWidget",
                label: "Field Selector Input Widget",
                forField: "Field__string.611cd7729f4658698208c2b7",
                widgetType: "FieldWidgetType.6a27e00200000000000000d1",
                configuration: { entityField: "entity" },
            },
            protectedFields: [
                "forField",
                "name",
                "widgetType",
            ],
        };
        this._systemConfigurations.push(fieldSelectorInputWidget);

        // color field
        const colorField = {
            configuration: {
                _hid: "Field__string.67ce1a01b3f4e7a1c0d5e030",
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "string",
                name: "color",
                label: "Color",
                optional: true,
                // Checked as a colour (isColorValue) when it is written.
                options: { format: "color" },
                defaultInputWidget: "FieldWidget.67ce1a01b3f4e7a1c0d5e040",
                defaultDisplayWidget: "FieldWidget.67ce1a01b3f4e7a1c0d5e041",
            },
            protectedFields: [],
        };
        this._systemConfigurations.push(colorField);

        const colorInputWidget = {
            configuration: {
                _hid: "FieldWidget.67ce1a01b3f4e7a1c0d5e040",
                type: "fieldWidget",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: "colorInputWidget",
                label: "Color Input Widget",
                forField: "Field__string.67ce1a01b3f4e7a1c0d5e030",
                widgetType: "FieldWidgetType.67ce1a01b3f4e7a1c0d5e003",
                configuration: {},
            },
            protectedFields: [
                "forField",
                "name",
                "widgetType",
            ],
        };
        this._systemConfigurations.push(colorInputWidget);

        const colorDisplayWidget = {
            configuration: {
                _hid: "FieldWidget.67ce1a01b3f4e7a1c0d5e041",
                type: "fieldWidget",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: "colorDisplayWidget",
                label: "Color Display Widget",
                forField: "Field__string.67ce1a01b3f4e7a1c0d5e030",
                widgetType: "FieldWidgetType.67ce1a01b3f4e7a1c0d5e004",
                configuration: {},
            },
            protectedFields: [
                "forField",
                "name",
                "widgetType",
            ],
        };
        this._systemConfigurations.push(colorDisplayWidget);


        // Modal picker for referenceMultiple — generally available widget
        // used by e.g. MenuSchema.action.link. See
        // apps/web/src/components/fields/inputWidgets/referenceMultiple/FieldReferenceMultipleModal.tsx
        const referenceMultipleModalWidget = {
            configuration: {
                _hid: "FieldWidget.6920eef100000000000000a2",
                type: "fieldWidget",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: "referenceMultipleModalWidget",
                label: "Reference Multiple Modal Picker",
                widgetType: "FieldWidgetType.6920eef100000000000000a1",
                configuration: {},
            },
            protectedFields: [
                "name",
                "widgetType",
            ],
        };
        this._systemConfigurations.push(referenceMultipleModalWidget);


        // Primary Menu — the default persona's menu. Apps parent a group for daily work here.
        this._systemConfigurations.push({
            configuration: {
                _hid: HOME_MENU_HID,
                type: "menu",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: "Home",
                label: "Home",
                action: {
                    link: HOME_DASHBOARD_HID,
                }
            },
            protectedFields: [
                "type",
                "bundle",
                "name",
            ]
        });

        
        // Setup Menu — the Setup persona's primary menu. Apps parent their own group here.
        this._systemConfigurations.push({
            configuration: {
                _hid: SETUP_MENU_HID,
                type: "menu",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: "setup",
                label: "Setup",
                icon: "tune",
                action: {
                    link: SETUP_DASHBOARD_HID,
                }
            },
            protectedFields: [
                "type",
                "bundle",
                "name",
            ]
        });


        // Admin Menu — opens the Admin Overview dashboard (was the custom "Welcome" page).
        this._systemConfigurations.push({
            configuration: {
                _hid: "Menu.611b822edddd2e37591acf25",
                type: "menu",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                label: "Admin",
                name: "admin",
                action: {
                    link: ADMIN_DASHBOARD_HID,
                }
            },
            protectedFields: [
                "type",
                "bundle",
                "name",
            ]
        });
    }


    public static getInstance(): SystemConfigurationService {
        if (!SystemConfigurationService.instance) {
            SystemConfigurationService.instance = new SystemConfigurationService();
        }

        return SystemConfigurationService.instance;
    }

    /**
     * initiates the SystemConfigurationService.
     *
     * @memberof SystemConfigurationService
     */
    public init() {

        // initiate all external configurations from other files
        for (const config of this._externalConfigurations) {
            this._systemConfigurations.push(config);
        }
    }


    /**
     * Returns all configurations of a specific configuration type
     *
     * @param {string} type
     * @return {*}  {Array<IValues>}
     * @memberof ConfigurationService
     */
    public getConfigurationsByType(type: string): Array<{
        configuration: IValues;
        protectedFields: Array<FieldPosition>;
    }> {
        return this._systemConfigurations.filter(item => item.configuration.type === type);
    }


    /**
     * Returns the hid of an already created system configuration
     * This is used to set the dependencies between configurations.
     *
     * @param {string} type
     * @param {string} bundle
     * @param {string} name
     * @return {*}  {string}
     * @memberof SystemConfigurationService
     */
    public getHid(type: string, bundle: string, name: string): string {
        const  bundleLookup = {
            system: "Bundle.60225c7f7b6d3248e45a5f00",
        };

        const bundleHid = isHidOfType(bundle, "Bundle") ? bundle : bundleLookup[bundle];

        const item = this._systemConfigurations.find(entry => entry.configuration.name === name && entry.configuration.type === type && entry.configuration.bundle === bundleHid);
        if (item) {
            return item.configuration._hid as string;
        }
        const external = this._externalConfigurations.find(entry => entry.configuration.name === name && entry.configuration.type === type && entry.configuration.bundle === bundleHid);
        if (external) {
            return external.configuration._hid as string;
        }

        console.log(`ERROR: getHid could not be resolved with type: ${type}, bundle: ${bundle} and name: ${name}. Maybe order of setConfiguration is incorrect?`);
    }


    /**
     * Sets any kind of configuration to the system configurations. Takes only impact when set before application boot.
     *
     * @param {{
     *         configuration: IValues;
     *         protectedFields: Array<FieldPosition>;
     *     }} config
     * @memberof SystemConfigurationService
     */
    public setConfiguration(externalConfiguration: SystemConfiguration) {
        this._externalConfigurations.push(externalConfiguration);
    }


    /**
     * Whether a configuration of this type and hid is provided by the system itself.
     *
     * System configurations live in code rather than in the configurations folder, so a lookup over
     * the configuration tree never finds them — yet they are perfectly valid references. Anything
     * that validates a reference before writing it has to ask here as well; the `deleted` field
     * docked into virtually every entity is the case that comes up constantly.
     */
    /**
     * Whether the system provides a configuration with this hid, whatever its type.
     *
     * The type-agnostic counterpart of {@link hasConfiguration}, for checking a bare reference: a
     * hid encodes its type in the prefix, but that prefix does not always match the config `type`
     * (`Field__boolean.…` is a `field`), so asking without one is both simpler and more correct.
     */
    public hasHid(hid: string): boolean {
        const matches = (entry: SystemConfiguration) => String(entry.configuration._hid) === hid;
        return this._systemConfigurations.some(matches) || this._externalConfigurations.some(matches);
    }


    public hasConfiguration(type: string, hid: string): boolean {
        const matches = (entry: SystemConfiguration) =>
            entry.configuration.type === type && String(entry.configuration._hid) === hid;

        // init() folds the externals into the system list, so checking both keeps this correct
        // before and after boot.
        return this._systemConfigurations.some(matches) || this._externalConfigurations.some(matches);
    }


    /**
     * Sets an important configuration directly into the system. An important
     * configuration is a system relevant configuration.
     *
     * @param {SystemConfiguration} config
     * @memberof SystemConfigurationService
     */
    public setSystemRelevantConfiguration(config: SystemConfiguration) {
        this._systemConfigurations.push(config);
    }

}

// Singleton export
export default SystemConfigurationService;