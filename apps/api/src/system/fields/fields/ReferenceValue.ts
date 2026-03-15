import SchemaBase from '../../schemas/SchemaBase.js';
import BaseCollection from '../BaseCollection.js';
import type { IValues } from '../BaseCollection.js';
import type Entity from '../../entities/Entity.js';
import type{ IEntity } from '../../entities/Entity.js';
import type EntitySchema from '../../entities/EntitySchema.js';
import type Form from '../../forms/Form.js';
import type { IForm } from '../../forms/Form.js';
import type FormSchema from '../../forms/FormSchema.js';
import type Bundle from '../../bundles/Bundle.js';
import type { IBundle } from '../../bundles/Bundle.js';
import type BundleSchema from '../../bundles/BundleSchema.js';
import type Field from '../Field.js';
import type { IField } from '../Field.js';
import type FieldSchema from './FieldSchema.js';
import type NodeTypeMeta from '../../workflows/nodes/nodeTypes/NodeTypeMeta.js';
import type { INodeTypeMeta } from '../../workflows/nodes/nodeTypes/NodeTypeMeta.js';
import type NodeTypeMetaSchema from '../../workflows/nodes/nodeTypes/NodeTypeMetaSchema.js';
import type Layout from '../../layout/Layout.js';
import type { ILayout } from '../../layout/Layout.js';
import type LayoutSchema from '../../layout/LayoutSchema.js';
import type Layout2 from '../../layout2/Layout2.js';
import type { ILayout2 } from '../../layout2/Layout2.js';
import type Layout2Schema from '../../layout2/Layout2Schema.js';
import type Workflow from '../../workflows/Workflow.js';
import type { IWorkflow } from '../../workflows/Workflow.js';
import type WorkflowSchema from '../../workflows/WorkflowSchemas.js';
import type { IView } from '../../views/View.js';
import type { IMicroservice } from '../../microservices/Microservice.js';
import type { ILayoutEmbedded } from '../../layout/embedded/LayoutEmbedded.js';
import type { IFieldWidgetType } from '../../fieldWidgets/FieldWidgetType.js';
import type { IFieldWidget } from '../../fieldWidgets/FieldWidget.js';
import type { IDisplay } from '../../displays/Display.js';
import type { ISchemaValidationOptions } from '../../schemas/ISchema.js';
import type { IMenu } from '../../menu/Menu.js';
import type { IPersona } from '../../personas/Persona.js';
import type { IUser } from '../../user/User.js';
import type View from '../../views/View.js';
import type ViewSchema from '../../views/ViewSchema.js';
import type User from '../../user/User.js';
import type ContentSchema from '../../content/ContentSchema.js';
import type Microservice from '../../microservices/Microservice.js';
import type MicroserviceSchema from '../../microservices/MicroserviceSchema.js';
import type LayoutEmbedded from '../../layout/embedded/LayoutEmbedded.js';
import type LayoutEmbeddedSchema from '../../layout/embedded/LayoutEmbeddedSchema.js';
import type FieldWidgetType from '../../fieldWidgets/FieldWidgetType.js';
import type FieldWidgetTypeSchema from '../../fieldWidgets/FieldWidgetTypeSchema.js';
import type FieldWidget from '../../fieldWidgets/FieldWidget.js';
import type FieldWidgetSchema from '../../fieldWidgets/FieldWidgetSchema.js';
import type Display from '../../displays/Display.js';
import type DisplaySchema from '../../displays/DisplaySchema.js';
import { ValidationMode } from '../../schemas/ISchema.js';
import type Menu from '../../menu/Menu.js';
import type MenuSchema from '../../menu/MenuSchema.js';
import type Persona from '../../personas/Persona.js';
import type PersonaSchema from '../../personas/PersonaSchema.js';

type Outputs = {
    "Entity": {
        value: Entity,
        schema: EntitySchema,
        obj: IEntity,
    },
    "Bundle": {
        value: Bundle,
        schema: BundleSchema,
        obj: IBundle,
    },
    "Field": {
        value: Field,
        schema: FieldSchema,
        obj: IField,
    },
    "FieldWidgetType": {
        value: FieldWidgetType,
        schema: FieldWidgetTypeSchema,
        obj: IFieldWidgetType,
    },
    "FieldWidget": {
        value: FieldWidget,
        schema: FieldWidgetSchema,
        obj: IFieldWidget,
    },
    "NodeTypeMeta": {
        value: NodeTypeMeta,
        schema: NodeTypeMetaSchema,
        obj: INodeTypeMeta,
    },
    "Layout": {
        value: Layout,
        schema: LayoutSchema,
        obj: ILayout,
    },
    "Layout2": {
        value: Layout2,
        schema: Layout2Schema,
        obj: ILayout2,
    },
    "LayoutEmbedded": {
        value: LayoutEmbedded,
        schema: LayoutEmbeddedSchema,
        obj: ILayoutEmbedded,
    },
    "Form": {
        value: Form,
        schema: FormSchema,
        obj: IForm,
    },
    "View": {
        value: View,
        schema: ViewSchema,
        obj: IView,
    },
    "Workflow": {
        value: Workflow,
        schema: WorkflowSchema,
        obj: IWorkflow,
    },
    "Microservice": {
        value: Microservice,
        schema: MicroserviceSchema,
        obj: IMicroservice,
    },
    "BaseCollection": {
        value: BaseCollection,
        schema: SchemaBase,
        obj: IValues,
    }
    "User": {
        value: User,
        schema: SchemaBase,
        obj: IUser,
    },
    "Display": {
        value: Display,
        schema: DisplaySchema,
        obj: IDisplay,
    },
    "Menu": {
        value: Menu,
        schema: MenuSchema,
        obj: IMenu,
    },
    "Persona": {
        value: Persona,
        schema: PersonaSchema,
        obj: IPersona,
    }
};

export default class ReferenceValue<T extends keyof Outputs = "BaseCollection"> extends String {

    private static _invalidationVersions: Map<string, number> = new Map();
    private static _listenerRegistered = false;

    private _schema: Outputs[T]["schema"];
    private _populatedData: Outputs[T]["value"];
    private _populatedDataRaw: Outputs[T]["obj"];
    private _cachedVersion: number = -1;

    /**
     * Registers a single static event listener that invalidates cached data
     * when update/create/delete events fire for a matching ID.
     */
    private static async _ensureListener() {
        if (ReferenceValue._listenerRegistered) return;
        ReferenceValue._listenerRegistered = true;

        const EventLogServiceModule = await import('../../eventLogs/EventLogService.js');
        EventLogServiceModule.default.getInstance().on([], ["update", "create", "delete"], (event) => {
            const payload = event.payload as Record<string, unknown> | undefined;
            const id = (payload?.data ?? payload?.content) as string | undefined;
            if (typeof id === "string") {
                const current = ReferenceValue._invalidationVersions.get(id) || 0;
                ReferenceValue._invalidationVersions.set(id, current + 1);
            }
        });
    }

    /**
     * Invalidates the cache for a specific ID. Can be called externally
     * to force re-resolution on next populate.
     */
    public static invalidate(id: string) {
        const current = ReferenceValue._invalidationVersions.get(id) || 0;
        ReferenceValue._invalidationVersions.set(id, current + 1);
    }

    /**
     * returns the schema of the referenced data
     *
     * @return {*}  {Promise<S>}
     * @memberof ReferenceValue
     */
    public async getSchema(): Promise<Outputs[T]["schema"]> {
        await this._setSchema();
        return this._schema;
    }

    /**
     * returns just the name of the schema without loading the schema
     *
     * @return {*}  {string}
     * @memberof ReferenceValue
     */
    public getSchemaName(): string {
        return this.toString().split('.')[0];
    }


    /**
     * resolves the schema of the referenced hid
     *
     * @private
     * @memberof ReferenceValue
     */
    private async _setSchema () {
        if (!this._schema) {
            const baseCollectionType = this.getSchemaName();
            if (baseCollectionType.startsWith("Content")) {
                // handles all content types
                const [type, bundle, entity] = baseCollectionType.split("__");
                
                const ContentService = await import( '../../content/ContentService.js');
                this._schema = ContentService.default.getInstance().getContentSchemaByName(bundle, entity);
            } else {
                const SchemaLoader = await import("../../schemas/SchemaService.js");
                
                // All others in a switch
                switch (baseCollectionType.toLowerCase()) {
                    case 'entity':
                            this._schema = SchemaLoader.default.getInstance().getSchema("entity");
                        break;
                    case 'bundle':
                        this._schema = SchemaLoader.default.getInstance().getSchema("bundle");
                        break;
                    case 'nodetypemeta':
                        this._schema = SchemaLoader.default.getInstance().getSchema("nodeTypeMeta");
                    case 'layout':
                        this._schema = SchemaLoader.default.getInstance().getSchema("layout");
                        break;
                    case 'layout2':
                        this._schema = SchemaLoader.default.getInstance().getSchema("layout2");
                        break;
                    case 'layoutembedded':
                        this._schema = SchemaLoader.default.getInstance().getSchema("layoutEmbedded");
                        break;
                    case 'form':
                        this._schema = SchemaLoader.default.getInstance().getSchema("form");
                        break;
                    case 'menu':
                        this._schema = SchemaLoader.default.getInstance().getSchema("menu");
                        break;
                    case 'view':
                        this._schema = SchemaLoader.default.getInstance().getSchema("form");
                        break;
                    case 'workflow':
                        this._schema = SchemaLoader.default.getInstance().getSchema("workflow");
                        break;
                    case 'microservice':
                        this._schema = SchemaLoader.default.getInstance().getSchema("microservice");
                        break;
                    case 'fieldwidgettype':
                        this._schema = SchemaLoader.default.getInstance().getSchema("fieldWidgetType");
                        break;
                    case 'fieldwidget':
                        this._schema = SchemaLoader.default.getInstance().getSchema("fieldWidget");
                        break;
                    case 'display':
                        this._schema = SchemaLoader.default.getInstance().getSchema("display");
                        break;
                    default:
                        if (baseCollectionType.startsWith("Field__")) {
                                const FieldService = await import('../FieldService.js');
                                this._schema = FieldService.default.getInstance().getFieldSchemaByName(baseCollectionType.split("__")[1]);
                                break;
                        }
                        throw new Error(`Reference error: this type ${baseCollectionType} is invalid`);
                }
            }
        }

        if (!this._schema) {
            throw new Error('Reference error: this type is invalid');
        }
    }


    /**
     * resolves the corresponding data of the reference
     *
     * @private
     * @memberof ReferenceValue
     */
    private async _populate() {
        await ReferenceValue._ensureListener();

        const id = this.toString();
        const currentVersion = ReferenceValue._invalidationVersions.get(id) || 0;

        // Cache is valid if we have populated data and version hasn't changed
        if (this._populatedData && this._cachedVersion === currentVersion) {
            return;
        }

        const baseCollectionType = id.split('.')[0];

        // Try _populatedDataRaw if available and no event-based invalidation happened
        if (this._populatedDataRaw && this._schema && this._cachedVersion === -1) {
            const schema = this._schema as SchemaBase;
            const build = schema.build(this._populatedDataRaw, undefined, {validationMode: ValidationMode.saveLoad});
            this._populatedData = build;
            this._cachedVersion = currentVersion;
            return;
        }

        let loadedData: Outputs[T]["value"];
        if (baseCollectionType.startsWith("Content")) {
            const [type, bundle, entity] = baseCollectionType.split("__");
            const ContentService = await import( '../../content/ContentService.js');
            loadedData = await (await ContentService.default.getInstance().getByNameAndId({bundle, entity, id}));
        } else {
            // For configuration types, try to resolve from the in-memory service.
            // If the service can't find the reference (e.g. in test context where
            // setPopulatedDataRaw was used), fall back to raw data.
            try {
                loadedData = await this._resolveFromService(baseCollectionType);
            } catch (e) {
                if (this._populatedDataRaw && this._schema) {
                    const schema = this._schema as SchemaBase;
                    const build = schema.build(this._populatedDataRaw, undefined, {validationMode: ValidationMode.saveLoad});
                    this._populatedData = build;
                    this._cachedVersion = currentVersion;
                    return;
                }
                throw e;
            }
        }
        this._populatedData = loadedData;
        this._cachedVersion = currentVersion;
    }

    private async _resolveFromService(baseCollectionType: string): Promise<Outputs[T]["value"]> {
        switch (baseCollectionType.toLowerCase()) {
            case 'entity':
                const EntityService = await import( '../../entities/EntityService.js');
                const entity = EntityService.default.getInstance().getEntityById(this.toString());
                if (!entity) {
                    throw new Error(`The entity ${this.toString()} could not be resolved. This reference does not exist`);
                }
                return entity;
            case 'bundle':
                const BundleService = await import('../../bundles/BundleService.js');
                const bundle = BundleService.default.getInstance().getBundleById(this.toString());
                if (!bundle) {
                    throw new Error(`The bundle ${this.toString()} could not be resolved. This reference does not exist`);
                }
                return bundle;
            case 'nodetypemeta':
                const NodeTypeMetaService = await import('../../workflows/nodes/nodeTypes/NodeTypeService.js');
                const nodeType = NodeTypeMetaService.default.getInstance().getNodeTypeMetaById(this.toString());
                if (!nodeType) {
                    throw new Error(`The nodeTypeMeta ${this.toString()} could not be resolved. This reference does not exist`);
                }
                return nodeType;
            case 'layout':
                const LayoutService = await import('../../layout/LayoutService.js');
                const layout = LayoutService.default.getInstance().getLayoutById(this.toString());
                if (!layout) {
                    throw new Error(`The layout ${this.toString()} could not be resolved. This reference does not exist`);
                }
                return layout;
            case 'layout2':
                const Layout2Service = await import('../../layout2/Layout2Service.js');
                const layout2 = Layout2Service.default.getInstance().getLayoutById(this.toString());
                if (!layout2) {
                    throw new Error(`The layout2 ${this.toString()} could not be resolved. This reference does not exist`);
                }
                return layout2;
            case 'layoutembedded':
                const LayoutEmbeddedService = await import('../../layout/LayoutService.js');
                const layoutEmbedded = LayoutEmbeddedService.default.getInstance().getLayoutEmbeddedById(this.toString());
                if (!layoutEmbedded) {
                    throw new Error(`The embedded layout ${this.toString()} could not be resolved. This reference does not exist`);
                }
                return layoutEmbedded;
            case 'form':
                const FormService = await import('../../forms/FormService.js');
                const form = FormService.default.getInstance().getFormById(this.toString());
                if (!form) {
                    throw new Error(`The form ${this.toString()} could not be resolved. This reference does not exist`);
                }
                return form;
            case 'menu':
                const MenuService = await import('../../menu/MenuService.js');
                const menu = MenuService.default.getInstance().getMenuById(this.toString());
                if (!menu) {
                    throw new Error(`The menu ${this.toString()} could not be resolved. This reference does not exist`);
                }
                return menu;
            case 'view':
                const ViewService = await import('../../views/ViewService.js');
                const view = ViewService.default.getInstance().getViewById(this.toString());
                if (!view) {
                    throw new Error(`The view ${this.toString()} could not be resolved. This reference does not exist`);
                }
                return view;
            case 'workflow':
                const WorkflowService = await import('../../workflows/WorkflowService.js');
                const workflow = WorkflowService.default.getInstance().getWorkflow(this.toString());
                if (!workflow) {
                    throw new Error(`The Workflow ${this.toString()} could not be resolved. This reference does not exist`);
                }
                return workflow;
            case 'microservice':
                const MicroserviceService = await import('../../microservices/MicroserviceService.js');
                const microservice = MicroserviceService.default.getInstance().getMicroserviceById(this.toString());
                if (!microservice) {
                    throw new Error(`The Microservice ${this.toString()} could not be resolved. This reference does not exist`);
                }
                return microservice;
            case 'fieldwidgettype':
                const FieldWidgetTypeService = await import('../../fieldWidgets/FieldWidgetTypeService.js');
                const fieldWidgetType = FieldWidgetTypeService.default.getInstance().getFieldWidgetTypeById(this.toString());
                if (!fieldWidgetType) {
                    throw new Error(`The FieldWidgetType ${this.toString()} could not be resolved. This reference does not exist`);
                }
                return fieldWidgetType;
            case 'fieldwidget':
                const FieldWidgetService = await import('../../fieldWidgets/FieldWidgetService.js');
                const fieldWidget = FieldWidgetService.default.getInstance().getFieldWidgetById(this.toString());
                if (!fieldWidget) {
                    throw new Error(`The FieldWidget ${this.toString()} could not be resolved. This reference does not exist`);
                }
                return fieldWidget;
            case 'display':
                const DisplayService = await import('../../displays/DisplayService.js');
                const display = DisplayService.default.getInstance().getDisplayById(this.toString());
                if (!display) {
                    throw new Error(`The Display ${this.toString()} could not be resolved. This reference does not exist`);
                }
                return display;

            default:
                if (baseCollectionType.startsWith("Field__")) {
                    const FieldService = await import('../FieldService.js');
                    const field = FieldService.default.getInstance().getFieldById(this.toString());

                    if (!field) {
                        throw new Error(`The field ${this.toString()} could not be resolved. This reference does not exist`);
                    }
                    return field;
                }
                throw new Error(`Reference error: this type ${baseCollectionType} is invalid`);
        }
    }

    /**
     * sets the populated data from outside without loading and validating
     *
     * @param {T} data
     * @memberof ReferenceValue
     */
    setPopulatedData(data: Outputs[T]["value"]) {
        this._populatedData = data as Outputs[T]["value"];
    }

    setPopulatedDataRaw(data: Outputs[T]["obj"]) {
        this._populatedDataRaw = data as Outputs[T]["obj"];
    }


    /**
     * returns the resolved data of the reference
     *
     * @return {*}  {Promise<T>}
     * @memberof ReferenceValue
     */
    async getPopulatedData(): Promise<Outputs[T]["value"]> {
        await this._setSchema();
        await this._populate();

        // content edge cases to generate a User Instance instead of a Content instance
        if (this._schema.name.startsWith("Content")) {
            const [, bundle, entity] = this._schema.name.split("__");

            if (bundle === "system" && entity === "users") {
                    const UserContent = await import('../../user/User.js');
                    this._populatedData = new UserContent.default(this._populatedData.values as IUser, this._schema as ContentSchema);
            }
        }

        return this._populatedData;
    }

    /**
     * returns the resolved data of the reference but with a given altered schema.
     *
     * @param {SchemaBase} schema
     * @return {*}  {Promise<BaseCollection>}
     * @memberof ReferenceValue
     */
    async getPopulatedDataWithSchema(schema: Outputs[T]["schema"], options?:  ISchemaValidationOptions): Promise<Outputs[T]["value"]> {
        await this._populate();

        // @ts-ignore
        const dataWithCustomSchema = schema.build(this._populatedData.values, undefined, options);

        // If the referenced value is a field then run again in the field instance function to get a real field instance
        if (dataWithCustomSchema.values.type === "field") {
            try {
                const getFieldInstance = await import('./index.js');
                return getFieldInstance.getFieldInstance(dataWithCustomSchema.getValuesSave());
            } catch (e) {
                console.log(e);
                console.log("Data failed:", dataWithCustomSchema.getValuesSave());
            }
        }

        return dataWithCustomSchema;
    }

}