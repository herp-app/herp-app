import _ from "lodash";
import type AssetTypeSchema from "../assetTypes/AssetTypeSchema.js";
import type BundleSchema from "../bundles/BundleSchema.js";
import ContextSchema from "../contexts/ContextSchema.js";
import type DashboardSchema from "../dashboards/DashboardSchema.js";
import type DisplaySchema from "../displays/DisplaySchema.js";
import type TimelineSchema from "../timelines/TimelineSchema.js";
import type ListSchema from "../lists/ListSchema.js";
import type TranslationSchema from "../translations/TranslationSchema.js";
import type EntitySchema from "../entities/EntitySchema.js";
import type FeatureSchema from "../features/FeatureSchema.js";
import EventLogSchema from "../eventLogs/EventLogSchema.js";
import type FieldWidgetSchema from "../fieldWidgets/FieldWidgetSchema.js";
import type FieldWidgetTypeSchema from "../fieldWidgets/FieldWidgetTypeSchema.js";
import type FormSchema from "../forms/FormSchema.js";
import type LayoutEmbeddedSchema from "../layout/embedded/LayoutEmbeddedSchema.js";
import type LayoutSchema from "../layout/LayoutSchema.js";
import type MenuSchema from "../menu/MenuSchema.js";
import type AppSchema from "../apps/model/AppSchema.js";
import PermissionSchema from "../permissions/PermissionSchema.js";
import type PersonaSchema from "../personas/PersonaSchema.js";
import type ViewSchema from "../views/ViewSchema.js";
import type WorkflowSchema from "../workflows/WorkflowSchema.js";
import ConfigTypeRegistry from "../configTypes/ConfigTypeRegistry.js";
import SchemaBase from "./SchemaBase.js";

/**
 * @file The schemas of the system's own document types (bundle, menu, permission, …), one instance
 * per type, created on first use. A config type registered in ConfigTypeRegistry gets the schema
 * class its descriptor names, and only that one: an unregistered type has none. The system types
 * that are no config type (context, permission, eventLog) keep the switch below.
 */

/** The schema each typed `getSchema` caller is answered with, by type. */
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
    feature?: FeatureSchema;
};

/** The system types without a config type descriptor, whose schemas this service builds itself. */
type SystemSchemas = Pick<SchemaRegistry, "context" | "permission" | "eventLog">;

class SchemaService {
    private static instance: SchemaService;

    private _registry: SystemSchemas = {};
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
        if (this._registry[schema.name as keyof SystemSchemas]) {
            return;
        }

        this._generics[schema.name] = schema;
    }

    /**
     * Get a generic schema without further typings
     * @param type 
     * @returns 
     */
    public getSchemaGeneric(type: string): SchemaBase | undefined {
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
        const t: string = _.lowerFirst(type);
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
        const system = t as keyof SystemSchemas;
        if (!this._registry[system]) {
            switch (system) {
                case "context":
                    this._registry.context = new ContextSchema();
                    break;
                case "permission":
                    this._registry.permission = new PermissionSchema();
                    break;
                case "eventLog":
                    this._registry.eventLog = new EventLogSchema();
                    break;
            }
        }


        return this._registry[system] as SchemaRegistry[T];
    }
}

export default SchemaService;
