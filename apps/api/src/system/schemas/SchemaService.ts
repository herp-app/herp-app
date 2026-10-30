import AssetTypeSchema from "../assetTypes/AssetTypeSchema.js";
import BundleSchema from "../bundles/BundleSchema.js";
import ContextSchema from "../contexts/ContextSchema.js";
import DashboardSchema from "../dashboards/DashboardSchema.js";
import DisplaySchema from "../displays/DisplaySchema.js";
import TimelineSchema from "../timelines/TimelineSchema.js";
import ListSchema from "../lists/ListSchema.js";
import TranslationSchema from "../translations/TranslationSchema.js";
import EntitySchema from "../entities/EntitySchema.js";
import EventLogSchema from "../eventLogs/EventLogSchema.js";
import FieldWidgetSchema from "../fieldWidgets/FieldWidgetSchema.js";
import FieldWidgetTypeSchema from "../fieldWidgets/FieldWidgetTypeSchema.js";
import FormSchema from "../forms/FormSchema.js";
import LayoutEmbeddedSchema from "../layout/embedded/LayoutEmbeddedSchema.js";
import LayoutSchema from "../layout/LayoutSchema.js";
import MenuSchema from "../menu/MenuSchema.js";
import AppSchema from "../apps/model/AppSchema.js";
import PermissionSchema from "../permissions/PermissionSchema.js";
import PersonaSchema from "../personas/PersonaSchema.js";
import ViewSchema from "../views/ViewSchema.js";
import WorkflowSchema from "../workflows/WorkflowSchema.js";
import ConfigTypeRegistry from "../configTypes/ConfigTypeRegistry.js";
import SchemaBase from "./SchemaBase.js";

/**
 * @file The schemas of the system's own document types (bundle, menu, permission, …), one instance
 * per type, created on first use. A config type registered in ConfigTypeRegistry gets the schema
 * class its descriptor names; every other type keeps the switch below.
 */

type SchemaRegistry = {
    bundle?: BundleSchema;
    fieldWidgetType?: FieldWidgetTypeSchema;
    fieldWidget?: FieldWidgetSchema;
    entity?: EntitySchema;
    form?: FormSchema;
    view?: ViewSchema;
    workflow?: WorkflowSchema;
    layout?: LayoutSchema;
    layoutEmbedded?: LayoutEmbeddedSchema;
    menu?: MenuSchema;
    persona?: PersonaSchema;
    app?: AppSchema;
    display?: DisplaySchema;
    dashboard?: DashboardSchema;
    assetType?: AssetTypeSchema;
    context?: ContextSchema;
    permission?: PermissionSchema;
    eventLog?: EventLogSchema;
    timeline?: TimelineSchema;
    list?: ListSchema;
    translation?: TranslationSchema;
};

class SchemaService {
    private static instance: SchemaService;

    private _registry: SchemaRegistry = {};
    /** The schema instances of registered config types, by type. */
    private _registeredSchemas: Map<string, SchemaBase> = new Map();
    private _generics: {[key: string]: SchemaBase} = {};
    
    public static getInstance(): SchemaService {
        if (!SchemaService.instance) {
            SchemaService.instance = new SchemaService();
        }
        
        return SchemaService.instance;
    }
    
    private constructor() {
    }

    /**
     * Adds a generic schema to the registry
     * @param type 
     */
    public setSchemaGeneric(schema: SchemaBase) {
        // skip all schemas in registry.
        if (this._registry[schema.name]) {
            return;
        }

        this._generics[schema.name] = schema;
    }

    /**
     * Get a generic schema without further typings
     * @param type 
     * @returns 
     */
    public getSchemaGeneric(type: string) : SchemaBase | undefined {
        if (this._generics[type]) {
            return this._generics[type];
        }

        // return also when requested generic schema is in registry 
        return this.getSchema(type as keyof SchemaRegistry);
    }


    /**
     * Get a Schema by a defined type
     * e.g. bundle, menu, permission, etc
     * @param type 
     * @returns 
     */
    public getSchema<T extends keyof SchemaRegistry>(type: T): SchemaRegistry[T] {
        const t = type.charAt(0).toLocaleLowerCase() + type.slice(1);
        const registered = ConfigTypeRegistry.getInstance().schemaClassOf(t);
        if (registered) {
            let schema = this._registeredSchemas.get(t);
            // A test registers its probes over the same singleton: a changed class gets its own instance.
            if (schema?.constructor !== registered) {
                schema = new registered();
                this._registeredSchemas.set(t, schema);
            }
            return schema as SchemaRegistry[T];
        }
        if (!this._registry[t]) {            
            switch (t) {
                case "bundle":
                    this._registry.bundle = new BundleSchema();
                    break;
                case "fieldWidgetType":
                    this._registry.fieldWidgetType = new FieldWidgetTypeSchema();
                    break;
                case "fieldWidget":
                    this._registry.fieldWidget = new FieldWidgetSchema();
                    break;
                case "entity":
                    this._registry.entity = new EntitySchema();
                    break;
                case "view":
                    this._registry.view = new ViewSchema();
                    break;
                case "workflow":
                    this._registry.workflow = new WorkflowSchema();
                    break;
                case "form":
                    this._registry.form = new FormSchema();
                    break;
                case "layout":
                    this._registry.layout = new LayoutSchema();
                    break;
                case "layoutEmbedded":
                    this._registry.layoutEmbedded = new LayoutEmbeddedSchema();
                    break;
                case "menu":
                    this._registry.menu = new MenuSchema();
                    break;
                case "persona":
                    this._registry.persona = new PersonaSchema();
                    break;
                case "app":
                    this._registry.app = new AppSchema();
                    break;
                case "display":
                    this._registry.display = new DisplaySchema();
                    break;
                case "dashboard":
                    this._registry.dashboard = new DashboardSchema();
                    break;
                case "assetType":
                    this._registry.assetType = new AssetTypeSchema();
                    break;
                case "context":
                    this._registry.context = new ContextSchema();
                    break;
                case "permission":
                    this._registry.permission = new PermissionSchema();
                    break;
                case "eventLog":
                    this._registry.eventLog = new EventLogSchema();
                    break;
                case "translation":
                    this._registry.translation = new TranslationSchema();
                    break;
                case "list":
                    this._registry.list = new ListSchema();
                    break;
                case "timeline":
                    this._registry.timeline = new TimelineSchema();
                    break;
            }
        }


        return this._registry[t];
    }
}

export default SchemaService;