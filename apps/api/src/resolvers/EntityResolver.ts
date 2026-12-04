import type { IFieldMigrationDecision } from "herp-types";
import { FEATURE_KEY, isHidOfType } from "herp-types";
import LabelService from "../system/labels/LabelService.js";
import type { IEntity, IEntityPopulated } from "../system/entities/Entity.js";
import type { IListResponse, IListSort } from "../system/utils/query/IQuery.js";
import type { ISchema } from "../system/schemas/ISchema.js";
import type { IFilter } from "../system/filters/Filter.js";
import EntityService from "../system/entities/EntityService.js";
import PermissionService from "../system/permissions/PermissionService.js";
import User from "../system/user/User.js";
import _ from 'lodash';
import EntitySchema from "../system/entities/EntitySchema.js";
import { populateByLevel, populateByPath, populateSchemaWidgets } from "../system/schemas/SchemaUtils.js";
import { MENU_POPULATE_EXCLUSIONS } from "../system/menu/menuPopulateExclusions.js";
import Resolver from "../system/resolver/Resolver.js";
import FilterService from "../system/filters/FilterService.js";
import { withoutFiltersOn } from "../system/filters/FilterFormSchema.js";
import BundleService from "../system/bundles/BundleService.js";
import SchemaService from "../system/schemas/SchemaService.js";
import PermissionError from "../system/permissions/PermissionError.js";
import { ENTITY_STRUCTURE_ACTIONS, userHasEntityContentAccess } from "../system/permissions/entityConfigAccess.js";
import { subjectOf } from "../system/permissions/PermissionChecker.js";
import ConfigTypeRegistry from "../system/configTypes/ConfigTypeRegistry.js";
import { normalizePopulateLevel } from "../system/utils/query/QueryUtils.js";

/**
 * @file Entity resolver: listing, reading, creating and updating entity configs, gated on the Entity
 * permission and, for reads, on a content right (read, create or update) on the entity itself.
 * What a user reads, its `_label` included, goes through the user's read mask. The entity list
 * populates one reference level unless the caller names a populateLevel. The default menu
 * keeps its workflow arm's target as a bare hid (MENU_POPULATE_EXCLUSIONS). An update hands a
 * description the designer cleared on to EntityService as null, so the yml loses it. The served
 * filter schema offers no filter on `feature`.
 */

/**
 * Reference hops the entity list populates when the caller names no populateLevel (the web never
 * sends one). The entity's own references (its fields, default menu and display) still arrive as
 * objects, as they did before; what those configs reference in turn (field widgets, menu actions,
 * …) stays a hid, which no list consumer reads. Without a bound the walk would follow the whole
 * config reference graph for every listed entity.
 */
const DEFAULT_LIST_POPULATE_LEVEL = 1;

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
        populate?: string | string[],
        populateLevel?: number; 
        q?: string;
    }): Promise<IListResponse<Partial<IEntityPopulated>>> {
        const { user, limit, skip, sort, populate, q } = args;
        // populateByLevel reads a missing or 0 maxLevel as "no limit", so level 0 skips it.
        const populateLevel = normalizePopulateLevel(args.populateLevel, DEFAULT_LIST_POPULATE_LEVEL);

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

        const entities = EntityService.getInstance().getEntities({filter, limit, skip, sort, q});
        // An entity config IS the field structure — gate the list on a content right
        // (read, create or update) on the entity itself, so a user only sees entities
        // they may work with.
        const accessibleEntities = entities.data.filter(item => userHasEntityContentAccess(item._hid, roles, ENTITY_STRUCTURE_ACTIONS, subjectOf(user)));
        const entitiesList = await Promise.all(accessibleEntities.map(async item => {
            // Always keep `bundle` as a hid (consistent with getEntityById; the
            // list consumer handles `string | IBundle`). The previous
            // `[populateLevel ? ["bundle"] : []]` populated bundle into an object
            // when no populateLevel was given.
            const entityItemByLevel = (populateLevel > 0
                ? await populateByLevel({data: item, exclude: [["bundle"]], excludeByType: MENU_POPULATE_EXCLUSIONS, maxLevel: populateLevel})
                : item.cloneValues()) as IEntityPopulated;
            const entityItemPath = populate ? await populateByPath({data: item, populate: Array.isArray(populate) ? populate : [populate]}) as IEntityPopulated : [];
            return _.merge(entityItemByLevel, entityItemPath);
        }));
        return {
            data: await LabelService.getInstance().attachAll(permissionReadChecker.applyPermissionOnContents(entitiesList), accessibleEntities, (values) => permissionReadChecker.applyPermissionOnContent(values)),
            length: entitiesList.length,
        };
    }

    public async getEntityByBundleByName(bundle: string, name: string, user: User): Promise<Partial<IEntityPopulated>> {
        const entityFilterSchema = FilterService.getInstance().getFilterSchema(new EntitySchema());
        const bundleHid = isHidOfType(bundle, "Bundle") ? bundle.toString() : BundleService.getInstance().getBundleByName(bundle)._hid.toString();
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
            // Reading an entity's fields requires a content right on it (read, create or update).
            if (!userHasEntityContentAccess(entity._hid, roles, ENTITY_STRUCTURE_ACTIONS, subjectOf(user))) {
                throw new PermissionError(permissionRead);
            }
            output = await populateByLevel({data: entity, exclude: [["bundle"]], excludeByType: MENU_POPULATE_EXCLUSIONS}) as IEntityPopulated;
        }

        return output ? LabelService.getInstance().attach(permissionReadChecker.applyPermissionOnContent(output), entity, (values) => permissionReadChecker.applyPermissionOnContent(values)) : undefined;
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
    public async updateEntity(id: string, entity: Partial<IEntity>, user: User, decisions?: Array<IFieldMigrationDecision>): Promise<Partial<IEntity>> {
        const roles = await user.getRoles();
        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionUpdate, roles, entity);
        const toUpdateWithPermission = permissionChecker.applyPermissionOnContent(entity);
        
        const loadedEntity = await EntityService.getInstance().getEntityById(id);
        const schemaUpdate = SchemaService.getInstance().getSchema("entity");
        
        //  makes a complete dataset out of partial data considering the permissions (strips forbidden fields)
        const entityUpdateData = schemaUpdate.build(toUpdateWithPermission as IEntity, loadedEntity.values);
        // The build drops a description the designer cleared, and the service's build would take the
        // stored one back: it travels on as null, so the yml loses it.
        const cleared = ConfigTypeRegistry.getInstance().clearedValues("entity", toUpdateWithPermission);

        // `decisions` is side-band data-migration context, not entity schema data.
        const entityToReturn = await EntityService.getInstance().updateEntity(id, { ...entityUpdateData.values, ...cleared }, 'form-designer', decisions);
        

        return PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(entityToReturn);
    }

    public async getEntitySchema(user: User): Promise<{schema: ISchema, filterSchema: ISchema}> {
        const schema = new EntitySchema();

        // Populate form filter to fill with widget data. The earlier
        // implementation wrapped the FilterFormSchema definition in a
        // synthetic KeyValue-keyed BaseCollection and ran it through
        // populateByLevel — which collapsed every inline Field via
        // FieldReferenceMultiple.validate to its synthetic hid string,
        // primed the cache fire-and-forget, then tried to re-resolve.
        // Slow primes (e.g. the nested `filters` multiple-of-block) lost
        // the race and arrived at the FE as raw hid strings instead of
        // populated objects. populateSchemaWidgets walks the ISchema in
        // place and only resolves the actual widget references — which
        // is the only thing this endpoint ever needed.
        // The filter form gets no filter on `feature`: no client can list the features, so the
        // picker of that filter would stay empty.
        const filterFormSchema = withoutFiltersOn(FilterService.getInstance().getFilterFormSchema(schema).getDefinition(), FEATURE_KEY);

        return {
            schema: await populateSchemaWidgets(schema.getDefinition()),
            filterSchema: await populateSchemaWidgets(filterFormSchema),
        };
    }
}

export default EntityResolver;
