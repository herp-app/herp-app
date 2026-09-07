import type { IContent } from "../system/content/Content.js";
import type { IUser } from "../system/user/User.js";
import type { IValues } from "../system/fields/BaseCollection.js";
import type { IListResponse, IListSort } from "../system/utils/query/IQuery.js";
import type { IFilter } from "../system/filters/Filter.js";
import type { Populate } from "../system/schemas/Population.js";
import ContentService from "../system/content/ContentService.js";
import { composeEffectiveSchema } from "herp-types";
import type { IDynamicSchemaSource, ISchema as ISchemaBase } from "herp-types";
import { toRuntimeSchemaDefinition } from "../system/fields/fields/runtimeSchemaDefinition.js";
import SchemaCache from "../system/schemas/SchemaCache.js";
import DynamicFilterSchemaService from "../system/filters/DynamicFilterSchemaService.js";
import HerpId from "../system/utils/idProvider/IdProvider.js";
import { getHid } from "../system/utils/helper.js";
import PermissionService from "../system/permissions/PermissionService.js";
import PermissionChecker from "../system/permissions/PermissionChecker.js";
import User from "../system/user/User.js";
import _ from 'lodash';
import ContentSchema from "../system/content/ContentSchema.js";
import { eachFieldDeep, populateByLevel, populateByPath, populateSchemaWidgets } from "../system/schemas/SchemaUtils.js";
import { ValidationMode } from "../system/schemas/ISchema.js";
import UserService from "../system/user/UserService.js";
import SocketService from "../api/websocket/SocketService.js";
import FilterService from "../system/filters/FilterService.js";
import BundleService from "../system/bundles/BundleService.js";
import { emitContentEvent } from "../system/eventLogs/emitContentEvent.js";
import EntityService from "../system/entities/EntityService.js";
import SearchService from "../system/search/SearchService.js";
import { getSearchEngine } from "../system/search/SearchEngineFactory.js";
import { indexNameFor } from "../system/search/searchDocument.js";
import type Filter from "../system/filters/Filter.js";
import type { SearchTypeQuery } from "../system/search/SearchService.js";
import type { SearchResult, SearchSort } from "../system/search/SearchEngine.js";
import type { ISchemaSearchConfig } from "herp-types";

/** Above this many filter-matched docs, free-text uses the capped engine-first path (A);
 *  at or below, the engine is restricted to the filtered set for exact results (B). */
const SEARCH_FILTER_THRESHOLD = 1000;
/** Cap on engine-first (A) text matches fetched before Mongo applies the filter. */
const SEARCH_TEXT_CAP = 1000;

/**
 * Service singleton to work with contents
 *
 * @class ContentService
 */
class ContentResolver {
    private static instance: ContentResolver;
    
    /**
     * Creates an instance of ContentService.
     * @memberof ContentService
     */
    private constructor() {
        const permissionService = PermissionService.getInstance();
        permissionService.register(permissionService.createPermission({
            label: `Permissions for all Contents`,
            type: "allow",
            schema: "Content",
            actions: ["create", "read", "update", "delete", "all"],
        }));

        permissionService.register(permissionService.createPermission({
            label: `Permissions to override createdBy and createdAt`,
            type: "allow",
            schema: "Special",
            fields: ["content", "createdFields"],
            actions: ["create"]
        }));
    }

    public static getInstance(): ContentResolver {
        if (!ContentResolver.instance) {
            ContentResolver.instance = new ContentResolver();

            // initiate
            // register all contents permission

            const contentSchemas = ContentService.getInstance().getContentSchemas();
            for (const schema of contentSchemas) {
                ContentResolver.instance._createPermissionForSchema(schema);
            }

        }

        return ContentResolver.instance;
    }


    /**
     * Registers for each field of a schema the permission
     *
     * @private
     * @param {ContentSchema} schema
     * @memberof ContentResolver
     */
    private _createPermissionForSchema(schema: ContentSchema) {
        const permissionService = PermissionService.getInstance();
        const bundle = BundleService.getInstance().getBundleByName(schema.bundle);
        const permission = PermissionService.getInstance().createPermission({
            // @todo resolve entity and bundle to put label into the string instead of machine name.
            label: `Permissions for {{t(${schema.entity}}} of bundle {{t(${bundle.name}}}`,
            type: "allow",
            schema: `Content__${bundle.name}__${schema.entity}`,
            actions: ["all", "read", "update", "create", "delete"]
        });

        permissionService.register(permission);

        eachFieldDeep(schema, (path, fieldName, field) => {
            const permissionPerField = PermissionService.getInstance().createPermission({
                // @todo resolve entity and bundle to put label into the string instead of machine name.
                label: `Permissions for the Field {{t(${field.label})}} {{t(${schema.entity}}} of bundle {{t(${bundle.name}}}`,
                type: "allow",
                schema: `Content__${bundle.name}__${schema.entity}`,
                fields: path,
                actions: ["all", "read", "update", "create", "delete"]
            });
    
            permissionService.register(permissionPerField);
        });
    }

    private _getBundleName(bundle: string) {
        return  bundle.startsWith("Bundle.") ? BundleService.getInstance().getBundleById(bundle).name : bundle;
    }

    /**
     * Returns all Contents for api endpoints
     * This considers the Permission and later filter selection.
     *
     * @param {User} user
     * @return {*}  {Promise<Array<Content>>}
     * @memberof ContentResolver
     */
    public async findContent(args : {
        user: User,
        bundle: string,
        entity: string,
        filter?: IFilter,
        /** Free-text query. Routed through the search engine (text only); the
         *  structured filter, sort and pagination stay on the Mongo path. */
        q?: string,
        limit?: number;
        skip?: number;
        sort?: IListSort;
        populate?: Array<string>,
        populateLevel?: number,
        tenant?: string,
    }): Promise<IListResponse<IValues>> {
        const {user, bundle, entity, tenant} = args;

        const bundleName = this._getBundleName(bundle);

        // Check has permission in general
        const permissionRead = PermissionService.getInstance().createPermission({
            label: `Read Content {{t(${entity}}}`,
            type: "allow",
            schema: `Content__${bundleName}__${entity}`,
            actions: ["read"]
        });

        const roles = await user.getRoles();

        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const permissionFilterAddition: IFilter = permissionReadChecker.getFilter();

        const schemaWithUser = ContentService.getInstance().getContentSchemaByName(bundle, entity);
        // Inject tenant filter for tenant-scoped entities. The tenants entity itself
        // has no `tenant` field (avoids self-cycles) and must be queryable across all tenants.
        const isTenantsEntity = bundleName === "system" && entity === "tenants";
        const tenantFilterAddition = (tenant && !isTenantsEntity) ? { tenant: { $eq: tenant } } : {};
        const filterMask: IFilter = {
            _hid: "",
            fields: {
                deleted: {$ne: true},
                ...tenantFilterAddition,
                ...args.filter?.fields ? args.filter.fields : {},
                ...permissionFilterAddition.fields,
            }
        };
        let filter = FilterService.getInstance().getFilterSchema(schemaWithUser).build(filterMask);

        // Free-text: route only the text match through the search engine, then keep
        // filtering/sorting/pagination on the Mongo path by adding `_hid IN [hits]`.
        if (args.q && args.q.trim()) {
            const searchConfig = EntityService.getInstance().getEntityByName(bundleName, entity)?.values.search as ISchemaSearchConfig | undefined;
            if (searchConfig?.enabled) {
                const textHids = await this._textSearchHids(bundleName, entity, args.q.trim(), filter);
                if (textHids.length === 0) {
                    return { data: [], length: 0 };
                }
                filterMask.fields._hid = { $in: textHids };
            } else {
                // Not indexed: keep the legacy Mongo full-text behaviour.
                (filterMask.fields as Record<string, unknown>).$text = { $search: args.q.trim() };
            }
            filter = FilterService.getInstance().getFilterSchema(schemaWithUser).build(filterMask);
        }

        // get all data
        const validationOptions = { validationMode: ValidationMode.saveLoad};
        const populate: Populate = {level: args.populateLevel, paths: args.populate ? args.populate.map(p => p.split(".")) : undefined};
        const contentList = await ContentService.getInstance().get(bundle, entity, {...args, filter, validationOptions, populate});

        let outputs: IValues[] = contentList.data.map(d => d.cloneValues());

        // populate
        if (args.populate || args.populateLevel) {
            for (const contentIndex in contentList.data) {
                if (contentList.data[contentIndex]) {
                    if (args.populate) {
                        outputs[contentIndex] = await populateByPath({
                            populate: args.populate,
                            data: contentList.data[contentIndex],
                            validationOptions,
                        });
                        continue;
                    } 
    
                    if (args.populateLevel) {
                        outputs[contentIndex] = await populateByLevel({
                            maxLevel: args.populateLevel,
                            data: contentList.data[contentIndex],
                            validationOptions,
                        });
                        continue;
                    }
                }
            }
        }

        // Apply permission on content
        outputs = permissionReadChecker.applyPermissionOnContents(outputs, {populate});

        return {
            data: outputs,
            length: contentList.length,
        };
    }


    /**
     * Full-text + filter search across one or more content types via the search
     * engine. Returns ranked `_hid` candidates only — hydration is a separate
     * call through this resolver (which applies field-level masking).
     *
     * Permissions are applied live, per type: a type the user cannot read is
     * skipped (`hasAccess()` gate); its read-filter (`getFilter()`) plus — for tenant-scoped
     * entities — the tenant filter are merged with the caller filter into that type's query.
     * No denormalized `_acl`, so permission changes take effect immediately.
     */
    public async search(args: {
        user: User;
        tenant?: string;
        q?: string;
        /** Content types as `bundle/entity`; omit to search all search-enabled types. */
        types?: Array<string>;
        filter?: IFilter;
        sort?: SearchSort[];
        page?: number;
        limit?: number;
        highlight?: Array<string>;
        facets?: Array<string>;
    }): Promise<SearchResult & { displays?: Record<string, string> }> {
        const roles = await args.user.getRoles();
        const targets = args.types?.length ? args.types.map(this._parseTypeKey) : this._allSearchEnabledTypes();

        const typeQueries: SearchTypeQuery[] = [];
        const displays: Record<string, string> = {};
        for (const target of targets) {
            if (!target) {
                continue;
            }
            const { bundle, entity } = target;
            const entityDefinition = EntityService.getInstance().getEntityByName(bundle, entity);
            const search = entityDefinition?.values.search as ISchemaSearchConfig | undefined;
            const resultDisplay = search?.resultDisplay;
            if (resultDisplay) {
                displays[`${bundle}__${entity}`] = String(resultDisplay);
            }
            const permissionRead = PermissionService.getInstance().createPermission({
                label: `Read Content {{t(${entity}}}`,
                type: "allow",
                schema: `Content__${bundle}__${entity}`,
                actions: ["read"],
            });
            // Use the checker directly (not PermissionService.checkPermission,
            // which throws on no access): a type the user cannot read is silently
            // skipped so a cross-type search never leaks which types exist.
            const checker = new PermissionChecker(permissionRead, roles);
            if (!checker.hasAccess()) {
                continue;
            }

            // Scope by tenant only where the entity is tenant-scoped: an entity opting out via
            // `disableTenantScope` (the tenants entity itself among them) carries no `tenant`
            // attribute in its index documents, so filtering on it would drop every hit. Unlike
            // the Mongo path this filter reaches the engine verbatim — nothing builds it against
            // the schema and silently removes the unknown field.
            const tenantScoped = (entityDefinition?.values as { disableTenantScope?: boolean } | undefined)?.disableTenantScope !== true;
            const tenantAddition = (args.tenant && tenantScoped) ? { tenant: { $eq: args.tenant } } : {};
            const filter = {
                fields: {
                    ...tenantAddition,
                    ...(args.filter?.fields ?? {}),
                    ...checker.getFilter().fields,
                },
            };
            typeQueries.push({ bundle, entity, filter: filter as unknown as SearchTypeQuery["filter"] });
        }

        const result = await SearchService.getInstance().search(typeQueries, {
            q: args.q,
            sort: args.sort,
            page: args.page,
            limit: args.limit,
            highlight: args.highlight,
            facets: args.facets,
        });
        return Object.keys(displays).length > 0 ? { ...result, displays } : result;
    }

    /**
     * Resolve the content hids matching free-text `q`, adaptively:
     * - **B (exact)** when the filtered set is small enough (`≤ SEARCH_FILTER_THRESHOLD`):
     *   restrict the engine to those hids, so no text match is lost to a cap.
     * - **A (capped)** otherwise: engine-first text match (`SEARCH_TEXT_CAP`); the
     *   structured filter is then applied by the Mongo path via `_hid IN [...]`.
     */
    private async _textSearchHids(bundle: string, entity: string, q: string, filter: Filter): Promise<string[]> {
        const engine = getSearchEngine();
        const indexName = indexNameFor(bundle, entity);
        const validationOptions = { validationMode: ValidationMode.saveLoad };

        const probe = await ContentService.getInstance().get(bundle, entity, { filter, limit: SEARCH_FILTER_THRESHOLD, validationOptions });
        if (probe.length <= SEARCH_FILTER_THRESHOLD) {
            const mHids = probe.data.map((c) => String(c.values._hid));
            if (mHids.length === 0) {
                return [];
            }
            const res = await engine.search(indexName, { q, filter: { fields: { _hid: { $in: mHids } } } as any, limit: SEARCH_FILTER_THRESHOLD });
            return res.hits.map((h) => h._hid);
        }
        const res = await engine.search(indexName, { q, limit: SEARCH_TEXT_CAP });
        return res.hits.map((h) => h._hid);
    }

    /** Parse a `bundle/entity` type key. */
    private _parseTypeKey(key: string): { bundle: string; entity: string } | undefined {
        const [bundle, entity] = key.split("/");
        return bundle && entity ? { bundle, entity } : undefined;
    }

    /** All search-enabled content types, as `{ bundle, entity }` (bundle names). */
    private _allSearchEnabledTypes(): Array<{ bundle: string; entity: string }> {
        const types: Array<{ bundle: string; entity: string }> = [];
        for (const entity of EntityService.getInstance().getEntities().data) {
            const search = entity.values.search as ISchemaSearchConfig | undefined;
            if (!search?.enabled) {
                continue;
            }
            const bundleId = String(entity.bundle);
            const bundle = bundleId.startsWith("Bundle.")
                ? BundleService.getInstance().getBundleById(bundleId)?.name
                : bundleId;
            if (bundle) {
                types.push({ bundle, entity: entity.name });
            }
        }
        return types;
    }


    /**
     * Returns a specific Content by id for api endpoints
     * This considers the Permission and later filter selection.
     *
     * @param {User} user
     * @return {*}  {Promise<Content>}
     * @memberof ContentResolver
     */
    public async getContentById(args:{
        user: User,
        bundle: string,
        entity: string,
        id: string,
        populate?: Array<string>,
        populateLevel?: number,
        tenant?: string,
    }): Promise<IValues> {
        const {user, bundle, entity, id, tenant} = args;
        const bundleName = this._getBundleName(bundle);
        const populate: Populate = {level: args.populateLevel, paths: args.populate ? args.populate.map(p => p.split(".")) : undefined};

        const permissionRead = PermissionService.getInstance().createPermission({
            label: `Permissions for the Content {{t(${entity}}} of bundle {{t(${bundle}}}`,
            type: "allow",
            schema: `Content__${bundleName}__${entity}`,
            actions: ["read"]
        });

        const roles = await user.getRoles();

        const fetchedContent = await ContentService.getInstance().getByNameAndId({bundle: bundleName, entity, id});

        // Check has permission in general
        const permissionReadChecker = PermissionService.getInstance().checkPermissionStrict(permissionRead, roles, fetchedContent);

        // Tenant scope check — content must belong to the request's tenant.
        // Skip for the tenants entity itself (no tenant field there).
        const isTenantsEntity = bundleName === "system" && entity === "tenants";
        if (fetchedContent && tenant && !isTenantsEntity) {
            const contentTenant = (fetchedContent.values as any).tenant?.toString?.() ?? (fetchedContent.values as any).tenant;
            if (contentTenant && contentTenant !== tenant) {
                return undefined as unknown as IValues;
            }
        }

        if (fetchedContent) {
            let output: IValues = fetchedContent.cloneValues();
            if (args.populate) {
                output = await populateByPath({
                    populate: args.populate,
                    data: fetchedContent,
                    validationOptions: {validationMode: ValidationMode.saveRead},
                });
            }

            if (args.populateLevel) {
                output = await populateByLevel({
                    maxLevel: args.populateLevel,
                    data: fetchedContent,
                    validationOptions: { validationMode: ValidationMode.saveRead }
                });
            }


            // Apply permission on content
            const result = permissionReadChecker.applyPermissionOnContent(output, {populate}) as IValues;

            // Per-record capabilities for the client (button/field gating).
            // Evaluated against the record's CURRENT state via hasAccessStrict, so
            // a filter-based disallow (e.g. no update once done==true) is reflected
            // before the user even edits — matching the server-side update gate.
            const can = (action: string): boolean => PermissionService.getInstance().permission(
                PermissionService.getInstance().createPermission({
                    label: `Content ${action}`,
                    type: "allow",
                    schema: `Content__${bundleName}__${entity}`,
                    actions: [action],
                }),
                roles,
            ).hasAccessStrict(fetchedContent);
            result._can = { update: can("update"), delete: can("delete") };
            return result;
        }
        return undefined;
    }


    /**
     * Creates a Content with user context
     *
     * @param {IContent} content
     * @param {User} user
     * @return {*}  {Promise<Content>}
     * @memberof ContentResolver
     */
    public async createContent(args: {user: User, bundle: string, entity: string, content: IContent, tenant?: string }): Promise<IValues> {
        const {user, bundle, entity, content, tenant} = args;
        const bundleName = this._getBundleName(bundle);
        const isTenantsEntity = bundleName === "system" && entity === "tenants";

        // Inject the tenant scope onto the content payload. The request tenant
        // (X-Tenant header, or the default tenant when absent) always wins over a
        // payload-supplied value — the tenant is request context, never user data.
        // The tenants entity itself has no `tenant` field, so we skip it there.
        if (!isTenantsEntity) {
            content.tenant = tenant;
        }
        const permissionCreate = PermissionService.getInstance().createPermission({
            label: `Permissions for the Content {{t(${entity}}} of bundle {{t(${bundleName}}}`,
            type: "allow",
            schema: `Content__${bundleName}__${entity}`,
            actions: ["create"]
        });

        // The audit-field override is granted by either role-permission shape:
        // the canonical `{schema: "Special", fields: [...]}` (Special
        // permissions are always relevant to a checker) and the flat schema
        // literal `Special__content__createdFields` that app manifests declare
        // (matched via the checker's schema-prefix regex, like
        // `Content__<bundle>` matches `Content__<bundle>__<entity>`).
        const permissionOverrideCreatedFields = PermissionService.getInstance().createPermission({
            label: `Permissions to override the audit fields (createdBy/createdAt/updatedBy/updatedAt)`,
            type: "allow",
            schema: `Special__content__createdFields`,
            actions: ["create"]
        });

        const permissionRead = PermissionService.getInstance().createPermission({
            label: `Permissions for the Content {{t(${entity}}} of bundle {{t(${bundleName}}}`,
            type: "allow",
            schema: `Content__${bundleName}__${entity}`,
            actions: ["read"]
        });


        const roles = await user.getRoles();
        
        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionCreate, roles, content);

        const schema = ContentService.getInstance().getContentSchemaByName(bundle, entity);

        // Enforce field-level create permissions for every user: strip fields
        // the user may not write. If a stripped field is required, the
        // schema.build below throws — that is the intended "partial write
        // access" error.
        const permittedContent = permissionChecker.applyPermissionOnContent(content);
        // Re-apply the tenant AFTER field-level permission stripping: the injected
        // `tenant` field is protected, so a plain (non-admin) role loses it in
        // applyPermissionOnContent — but it is request context set by the server,
        // never user data, and must reach the write regardless of the caller's
        // field permissions.
        if (!isTenantsEntity) {
            permittedContent.tenant = tenant;
        }

        // The audit fields (createdBy/createdAt and their updated* siblings)
        // are forced to the acting user and now — EXCEPT when the user holds
        // the override permission, in which case the payload values win. This
        // lets the integrator replay the original author/timestamps from the
        // source system (e.g. AvERP) instead of stamping itself as the creator.
        const audit = {
            createdBy: user.values,
            updatedBy: user.values,
            createdAt: new Date(),
            updatedAt: new Date(),
        };
        const overrideDatePermissionChecker = PermissionService.getInstance().permission(permissionOverrideCreatedFields, roles);
        // buildPrepared: fields whose schema is resolved at runtime need their
        // asynchronous preparation pass before the synchronous validation.
        const contentToCreate = overrideDatePermissionChecker.hasAccessStrict(content)
            ? await schema.buildPrepared({ ...audit, ...permittedContent }) // payload wins → keeps original author/timestamps
            : await schema.buildPrepared({ ...permittedContent, ...audit }); // audit wins → acting user + now
        
        let contentCreated;

        // Special case for user creation -> Proxy information to UserService
        if (contentToCreate.bundle.toString() === "Bundle.60225c7f7b6d3248e45a5f00" && contentToCreate.entity === "users") {
            contentCreated = await UserService.getInstance().createUser(contentToCreate.cloneValues() as IUser);
        } else {
            contentCreated = await ContentService.getInstance().create(contentToCreate);
        }

        
        // Run content again through the permission filter before returning.
        //
        // The options belong in the THIRD parameter and the key is
        // `validationMode`. Passed as the second one it landed in
        // `dataBeforeUpdate`, and a truthy object there made `build` infer
        // UPDATE — which counts as authoring, so this read-back re-ran the full
        // write validation instead of the tolerant `saveLoad` the author meant.
        // Harmless for plain fields; a field resolving its schema at runtime
        // (dynamicDocumentValues) has no prepared schema here and failed the
        // create AFTER the record was already written.
        const contentToReturn = schema.build(
            permissionChecker.applyPermissionOnContent(contentCreated.values),
            undefined,
            { validationMode: ValidationMode.saveLoad },
        );

        // Trigger events. `payload.data` carries the generic content-change
        // meta (before/after/actor/tenant) so EventLog doubles as the
        // content-change bus consumed by the Versions module (and, later,
        // the search indexer).
        emitContentEvent({
            action: "create",
            bundle: bundleName,
            entity,
            hid: contentToReturn._hid.toString(),
            after: contentToReturn.cloneValues(),
            actor: user._hid.toString(),
            tenant,
        });

        return PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(contentToReturn);
    }

    /**
     * Update a Content with user context
     *
     * @param {IContent} content
     * @param {User} user
     * @return {*}  {Promise<Content>}
     * @memberof ContentResolver
     */
    public async updateContent(args: {user: User, bundle: string, entity: string, id: string, content: Partial<IContent>, tenant?: string}): Promise<IValues> {
        const {user, bundle, entity, id, content, tenant} = args;
        const bundleName = this._getBundleName(bundle);
        const permissionUpdate = PermissionService.getInstance().createPermission({
            label: `Permissions for the Content {{t(${entity}}} of bundle {{t(${bundleName}}}`,
            type: "allow",
            schema: `Content__${bundleName}__${entity}`,
            actions: ["update"]
        });

        const permissionRead = PermissionService.getInstance().createPermission({
            label: `Permissions for the Content {{t(${entity}}} of bundle {{t(${bundleName}}}`,
            type: "allow",
            schema: `Content__${bundleName}__${entity}`,
            actions: ["read"]
        });

        // Same override as in createContent (both role-permission shapes, see
        // there): holders replay the original editor/timestamps from a source
        // system instead of being stamped as `updatedBy`.
        const permissionOverrideCreatedFields = PermissionService.getInstance().createPermission({
            label: `Permissions to override the audit fields (createdBy/createdAt/updatedBy/updatedAt)`,
            type: "allow",
            schema: `Special__content__createdFields`,
            actions: ["update"]
        });

        const roles = await user.getRoles();

        const loadedContent = await ContentService.getInstance().getByNameAndId({bundle, entity, id, validationOptions: { validationMode: ValidationMode.saveLoad}});

        // Gate the update on the CURRENT persisted record, not on the incoming
        // payload: a filter-based `disallow` (e.g. "deny update once done==true")
        // must be evaluated against the record's real state. Checking the payload
        // let a client bypass the deny by simply omitting the filtered field.
        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionUpdate, roles, loadedContent);

        // Tenant scope check — only content from the active tenant may be updated.
        const isTenantsEntity = bundleName === "system" && entity === "tenants";
        if (loadedContent && tenant && !isTenantsEntity) {
            const contentTenant = (loadedContent.values as any).tenant?.toString?.() ?? (loadedContent.values as any).tenant;
            if (contentTenant && contentTenant !== tenant) {
                return undefined as unknown as IValues;
            }
        }

        // Field-level masking stays on the PAYLOAD (which fields the user may
        // write) but must NOT re-run the record-state gate above — otherwise
        // legitimately transitioning the record into the filtered state (e.g.
        // setting done=true to close it) would be stripped. `getNotPermittedFieldPaths`
        // ignores field-less filter permissions, so only true field-level
        // disallows mask here; the record-state deny is enforced by the gate above.
        const forbiddenPaths = permissionChecker.getNotPermittedFieldPaths(content);
        const contentToUpdateWithPermission = _.omit(content, forbiddenPaths.map(p => p.join("."))) as Partial<IContent>;

        // Generate content to update
        let contentToUpdate = {...contentToUpdateWithPermission as IContent, updatedBy: user.values, updatedAt: new Date()};

        // With the override permission the payload wins: supplied
        // updatedBy/updatedAt (and createdBy/createdAt riding in the payload)
        // survive instead of being stamped with the acting user / now. This
        // lets the integrator replay the original editor and save timestamp
        // from the source system (e.g. AvERP). Fields missing from the payload
        // still fall back to the acting-user stamp.
        const overrideDatePermissionChecker = PermissionService.getInstance().permission(permissionOverrideCreatedFields, roles);
        if (overrideDatePermissionChecker.hasAccessStrict(content)) {
            contentToUpdate = {updatedBy: user.values, updatedAt: new Date(), ...contentToUpdateWithPermission};
        }

        // perform the update with a schema. Preparation and the sub-schema cache
        // are shared with ContentService.update below, so the whole REST update
        // resolves each runtime schema source once and builds each sub-schema once.
        const schema = ContentService.getInstance().getContentSchemaByName(bundle, entity);
        const prepared = await schema.prepare(contentToUpdate, loadedContent.values);
        const schemaCache = new SchemaCache();
        const contentUpdateData = schema.build(contentToUpdate, loadedContent.values, { prepared, schemaCache });

        // perform the update and getting the complete data without handling permission back
        const updatedContent = await ContentService.getInstance().update(id, contentUpdateData, { prepared, schemaCache });
        const contentToReturnWithPermission = PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(updatedContent);

        // Trigger events over Socket. `payload.data` carries before/after so
        // the Versions module can compute the field-level diff.
        emitContentEvent({
            action: "update",
            bundle: bundleName,
            entity,
            hid: updatedContent._hid.toString(),
            before: loadedContent.cloneValues(),
            after: updatedContent.cloneValues(),
            actor: user._hid.toString(),
            tenant,
        });
        return contentToReturnWithPermission;
    }


    public async deleteContent(args: {user: User, bundle: string, entity: string, id: string, tenant?: string}): Promise<IValues> {
        const {user, bundle, entity, id, tenant} = args;
        const bundleName = this._getBundleName(bundle);
        const permissionDelete = PermissionService.getInstance().createPermission({
            label: `Permissions for the Content {{t(${entity}}} of bundle {{t(${bundle}}}`,
            type: "allow",
            schema: `Content__${bundleName}__${entity}`,
            actions: ["delete"]
        });

        const permissionRead = PermissionService.getInstance().createPermission({
            label: `Permissions for the Content {{t(${entity}}} of bundle {{t(${bundle}}}`,
            type: "allow",
            schema: `Content__${bundleName}__${entity}`,
            actions: ["read"]
        });

        const roles = await user.getRoles();

        const loadedContent = await ContentService.getInstance().getByNameAndId({bundle, entity, id, validationOptions: { validationMode: ValidationMode.saveLoad}});
        PermissionService.getInstance().checkPermissionStrict(permissionDelete, roles, loadedContent);

        // Tenant scope check — only content from the active tenant may be deleted.
        const isTenantsEntity = bundleName === "system" && entity === "tenants";
        if (loadedContent && tenant && !isTenantsEntity) {
            const contentTenant = (loadedContent.values as any).tenant?.toString?.() ?? (loadedContent.values as any).tenant;
            if (contentTenant && contentTenant !== tenant) {
                return undefined as unknown as IValues;
            }
        }

        const schema = ContentService.getInstance().getContentSchemaByName(bundle, entity);
        const contentUpdateData = schema.build({deleted: true, updatedBy: user.values, updatedAt: new Date()}, loadedContent.values);

        // perform the update and getting the complete data without handling permission back
        const updatedContent = await ContentService.getInstance().update(id, contentUpdateData);
        const contentToReturnWithPermission = PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(updatedContent);


        // Trigger events over Socket. `payload.data` carries before/after so
        // the Versions module records the delete with the prior values.
        emitContentEvent({
            action: "delete",
            bundle: bundleName,
            entity,
            hid: updatedContent._hid.toString(),
            before: loadedContent.cloneValues(),
            after: updatedContent.cloneValues(),
            actor: user._hid.toString(),
            tenant,
        });
        return contentToReturnWithPermission;
    }

    public async getFilterSchema(args: {user: User, bundle: string, entity: string, source?: string}) {
        const {user, bundle, entity, source} = args;
        const roles = await user.getRoles();

        const permissionRead = PermissionService.getInstance().createPermission({
            label: `Permission to read content filter schema`,
            type: "allow",
            schema: `Content__${bundle}__${entity}`,
            actions: ["read"]
        });
        PermissionService.getInstance().checkPermission(permissionRead, roles);

        const contentSchema = ContentService.getInstance().getContentSchemaByName(bundle, entity);
        const filterFormSchemaDefinition = FilterService.getInstance().getFilterFormSchema(contentSchema).getDefinition();

        // Runtime-schema attributes join the offer: SCOPED to one source
        // record when the caller names it (a view pinned to one product),
        // else the cached type-level aggregate. Merged before widget
        // population so attribute value inputs resolve their widgets too.
        const dynamicEntries = source
            ? await DynamicFilterSchemaService.getInstance().getScopedEntries(user, bundle, entity, source)
            : await DynamicFilterSchemaService.getInstance().getAggregateEntries(bundle, entity);
        DynamicFilterSchemaService.getInstance().mergeIntoFilterFormDefinition(filterFormSchemaDefinition, dynamicEntries);

        return populateSchemaWidgets(filterFormSchemaDefinition);
    }


    /**
     * The EFFECTIVE schema a `dynamicDocumentSchema` field carries on one record:
     * its own entries composed with whatever it inherits.
     *
     * One implementation for every consumer. The field pair resolves inheritance
     * on the server anyway (see its `prepare`), and the two authoring widgets
     * would otherwise each rebuild the same chain — record → entity definition →
     * inheritance declaration → parent record — in the browser.
     *
     * Read-only and tolerant: an unreadable parent yields the record's own
     * entries rather than an error, so a broken reference never blocks editing.
     */
    public async getEffectiveSchema(args: { user: User, hid: string, fieldName: string }): Promise<{ own: ISchemaBase, inherited: ISchemaBase, schema: ISchemaBase, inheritedFrom?: string }> {
        const { user, hid, fieldName } = args;

        const [, bundle, entity] = new HerpId(hid).getType().split("__");

        const content = await this.getContentById({ user, bundle, entity, id: hid });
        const own = (content?.[fieldName] ?? {}) as ISchemaBase;

        const schema = ContentService.getInstance().getContentSchemaByName(bundle, entity);
        const field = schema?.fields?.[fieldName] as { inheritFrom?: IDynamicSchemaSource } | undefined;

        // `own` / `inherited` stay the stored entries (the schema designer edits
        // them); `schema` is what gets RENDERED and is composed through the
        // field classes so composites carry their components (a measure its
        // unit enumeration) — bare entries leave the widgets without units.
        const inheritFrom = field?.inheritFrom;
        if (!inheritFrom) return { own, inherited: {}, schema: toRuntimeSchemaDefinition(own, fieldName) };

        const parentHid = getHid(content?.[inheritFrom.referenceField]);
        if (!parentHid) return { own, inherited: {}, schema: toRuntimeSchemaDefinition(own, fieldName) };

        let inherited: ISchemaBase = {};
        try {
            const [, parentBundle, parentEntity] = new HerpId(parentHid).getType().split("__");
            const parent = await this.getContentById({ user, bundle: parentBundle, entity: parentEntity, id: parentHid });
            const value = parent?.[inheritFrom.schemaField];
            if (value && typeof value === "object") inherited = value as ISchemaBase;
        } catch {
            inherited = {}; // unreadable parent — fall back to the record's own entries
        }

        // The parent's hid rides along so a consumer can INVALIDATE on its
        // update events — the resolved schema changes when either side does.
        return {
            own,
            inherited,
            schema: toRuntimeSchemaDefinition(composeEffectiveSchema(inherited, own).schema, fieldName),
            inheritedFrom: parentHid,
        };
    }

}

export default ContentResolver;
