import { IEntity, IEntityPopulated } from "../system/entities/Entity";
import EntityService from "../system/entities/EntityService";
import PermissionService from "../system/permissions/PermissionService";
import User from "../system/user/User";
import * as _ from 'lodash';
import EntitySchema from "../system/entities/EntitySchema";
import { populateByLevel } from "../system/schemas/SchemaUtils";
import SocketService from "../api/websocket/SocketService";
import { IListResponse, IListSort } from "../system/utils/query/IQuery";
import { ISchema } from "../system/schemas/ISchema";
import { IFilter } from "../system/filters/Filter";
import FilterService from "../system/filters/FilterService";
import Schema from "../system/schemas/Schema";
import FieldService from "../system/fields/FieldService";
import BundleService from "../system/bundles/BundleService";
import SchemaService from "../system/schemas/SchemaService";

// @ts-ignore
SocketService.getInstance = jest.fn().mockImplementation(() => { 
    return {getNamespace: () => ({emit: () => {}})}; 
});

const permissionRead = PermissionService.getInstance().createPermission({
    label: "Read a Entity",
    type: "allow",
    schema: `Entity`,
    actions: ["read"]
});

const permissionUpdate = PermissionService.getInstance().createPermission({
    label: "Update a Entity",
    type: "allow",
    schema: `Entity`,
    actions: ["update"],
});

const permissionCreate = PermissionService.getInstance().createPermission({
    label: "Create a Entity",
    type: "allow",
    schema: `Entity`,
    actions: ["create"],
});


/**
 * Service singleton to work with entities
 *
 * @class EntityService
 */
class EntityResolver {
    private static instance: EntityResolver;
    
    /**
     * Creates an instance of EntityService.
     * @memberof EntityService
     */
    private constructor() {
        const permissionService = PermissionService.getInstance();
        permissionService.register(permissionCreate);
        permissionService.register(permissionUpdate);
        permissionService.register(permissionRead);
    }

    public static getInstance(): EntityResolver {
        if (!EntityResolver.instance) {
            EntityResolver.instance = new EntityResolver();
        }

        return EntityResolver.instance;
    }


    /**
     * Returns all Entities for api endpoints
     * This considers the Permission and later filter selection.
     *
     * @param {User} user
     * @return {*}  {Promise<Array<Entity>>}
     * @memberof EntityResolver
     */
    public async getEntities(args: {
        user: User;
        filter?: IFilter<IEntity>, 
        limit?: number; 
        skip?: number; 
        sort?: IListSort;
    }): Promise<IListResponse<Partial<IEntityPopulated>>> {
        const { user, limit, skip, sort } = args;

        const roles = await user.getRoles();
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const schema = SchemaService.getInstance().getSchema("entity");
        const permissionFilterAddition: IFilter = permissionReadChecker.getFilter();
        const filterMask: IFilter = {
            _hid: "",
            fields: {
                deleted: {$ne: true},
                ...args.filter?.fields ? args.filter.fields : {},
                ...permissionFilterAddition.fields,
            }
        };
        const filter = FilterService.getInstance().getFilterSchema(schema).build(filterMask);

        const entities = EntityService.getInstance().getEntities({filter, limit, skip, sort});
        const entitiesList = await Promise.all(entities.data.map(async item => await populateByLevel({data: item, exclude: [["bundle"]]}) as IEntityPopulated));
        return {
            data: permissionReadChecker.applyPermissionOnContents(entitiesList),
            length: entities.length,
        };
    }

    public async getEntityByBundleByName(bundle: string, name: string, user: User): Promise<Partial<IEntityPopulated>> {
        const entityFilterSchema = FilterService.getInstance().getFilterSchema(new EntitySchema());
        const bundleHid = bundle.startsWith("Bundle.") ? bundle.toString() : BundleService.getInstance().getBundleByName(bundle)._hid.toString();
        const filter = entityFilterSchema.build({fields: { name: {$eq: name}, bundle: {$eq: bundleHid}}});
        const data = EntityService.getInstance().getEntities({filter});

        if (data.length === 1) {
            return this.getEntityById(data.data[0]._hid.toString(), user);
        }
    }


    /**
     * Returns a specific Entity by id for api endpoints
     * This considers the Permission and later filter selection.
     *
     * @param {User} user
     * @return {*}  {Promise<Entity>}
     * @memberof EntityResolver
     */
    public async getEntityById(id: string, user: User): Promise<Partial<IEntityPopulated>> {
        const roles = await user.getRoles();

        // check general read permission
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const entity = EntityService.getInstance().getEntityById(id);
        let output: IEntityPopulated;

        if (entity) {
            output = await populateByLevel({data: entity, exclude: [["bundle"]]}) as IEntityPopulated;
        }

        return  output ? permissionReadChecker.applyPermissionOnContent(output) : undefined;
    }


    /**
     * Creates a Entity with user context
     *
     * @param {IEntity} entity
     * @param {User} user
     * @return {*}  {Promise<Entity>}
     * @memberof EntityResolver
     */
    public async createEntity(entity: IEntity, user: User): Promise<Partial<IEntity>> {
        const roles = await user.getRoles();

        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionCreate, roles, entity);

        // get schema with permissions
        const schema = SchemaService.getInstance().getSchema("entity");
        const entityToCreate = schema.build({
            ...permissionChecker.applyPermissionOnContent(entity) as IEntity,
            _hid: undefined,
            type: "entity",
            fields: entity.fields ? entity.fields : {},
        });
        const entityToReturn = await EntityService.getInstance().createEntity(entityToCreate.values as IEntity);

        // Trigger events
        SocketService.getInstance().getNamespace("events").emit("entities:update", new Date());

        return PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(entityToReturn);
    }

    /**
     * Update a Entity with user context
     *
     * @param {IEntity} entity
     * @param {User} user
     * @return {*}  {Promise<Entity>}
     * @memberof EntityResolver
     */
    public async updateEntity(id: string, entity: Partial<IEntity>, user: User): Promise<Partial<IEntity>> {
        const roles = await user.getRoles();
        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionUpdate, roles, entity);
        const toUpdateWithPermission = permissionChecker.applyPermissionOnContent(entity);
        
        const loadedEntity = await EntityService.getInstance().getEntityById(id);
        const schemaUpdate = SchemaService.getInstance().getSchema("entity");
        
        //  makes a complete dataset out of partial data considering the permissions (strips forbidden fields)
        const entityUpdateData = schemaUpdate.build(toUpdateWithPermission as IEntity, loadedEntity.values);

        const entityToReturn = await EntityService.getInstance().updateEntity(id, entityUpdateData.values);
        
        // Trigger events
        SocketService.getInstance().getNamespace("events").emit("entities:update", new Date());
        
        return PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(entityToReturn);
    }

    public async getEntitySchema(user: User): Promise<{schema: ISchema, filterSchema: ISchema}> {
        const schema = new EntitySchema();

        // Populate form filter to fill with widget data
        const filterFormSchema = FilterService.getInstance().getFilterFormSchema(schema).getDefinition();
        const filterSchemaSchema = new Schema("FilterSchemaSchema").setField("structure", FieldService.getInstance().getFieldById("Field__keyValue.603fa96c6b1f762929c58e62"));
        const filterBC = filterSchemaSchema.build({structure: filterFormSchema});

        return {
            schema: schema.getDefinition(),
            filterSchema: (await populateByLevel({data: filterBC, exclude: [["bundle"]]})).structure as ISchema,
        };
    }
}

export default EntityResolver;
