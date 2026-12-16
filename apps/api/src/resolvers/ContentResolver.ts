import type Content from "../system/content/Content.js";
import type { IContent } from "../system/content/Content.js";
import type { IUser } from "../system/user/User.js";
import type BaseCollection from "../system/fields/BaseCollection.js";
import type { IValues } from "../system/fields/BaseCollection.js";
import type { IListResponse, IListSort } from "../system/utils/query/IQuery.js";
import type { IFilter } from "../system/filters/Filter.js";
import type { Populate } from "../system/schemas/Population.js";
import ContentService from "../system/content/ContentService.js";
import { CONTENT_TYPE_ROOT, contentTypeOf, isHidOfType, joinType, parseContentHid } from "herp-types";
import { composeEffectiveSchema } from "herp-core";
import type { IDynamicSchemaSource, IRecordCapabilities, ISchema as ISchemaBase } from "herp-types";
import { toRuntimeSchemaDefinition } from "../system/fields/fields/runtimeSchemaDefinition.js";
import SchemaCache from "../system/schemas/SchemaCache.js";
import DynamicFilterSchemaService from "../system/filters/DynamicFilterSchemaService.js";
import SchemaService from "../system/schemas/SchemaService.js";
import HerpId from "../system/utils/idProvider/IdProvider.js";
import { allOf, getHid, hidIdPart } from "../system/utils/helper.js";
import PermissionService from "../system/permissions/PermissionService.js";
import type PermissionChecker from "../system/permissions/PermissionChecker.js";
import { subjectOf, type IPermissionSubject } from "../system/permissions/PermissionChecker.js";
import { OWN_ACTIONS } from "herp-core";
import User from "../system/user/User.js";
import type Role from "../system/user/Role.js";
import _ from 'lodash';
import ContentSchema from "../system/content/ContentSchema.js";
import { eachFieldDeep, populateByLevel, populateByPath, populateSchemaWidgets, referencesAsHids, referencesAsStored } from "../system/schemas/SchemaUtils.js";
import { ValidationMode } from "../system/schemas/ISchema.js";
import type { RecordReader } from "../system/schemas/ISchema.js";
import UserService from "../system/user/UserService.js";
import SocketService from "../api/websocket/SocketService.js";
import FilterService from "../system/filters/FilterService.js";
import BundleService from "../system/bundles/BundleService.js";
import { timed, timedSync } from "../system/utils/requestTiming.js";
import { mapWithConcurrency } from "../system/utils/concurrency.js";
import { emitContentEvent } from "../system/eventLogs/emitContentEvent.js";
import EntityService from "../system/entities/EntityService.js";
import LabelService from "../system/labels/LabelService.js";
import SearchService from "../system/search/SearchService.js";
import { getSearchEngine } from "../system/search/SearchEngineFactory.js";
import { indexNameFor } from "../system/search/searchDocument.js";
import type Filter from "../system/filters/Filter.js";
import type { SearchTypeQuery } from "../system/search/SearchService.js";
import type { SearchResult, SearchSort } from "../system/search/SearchEngine.js";
import type { ISchemaSearchConfig, BulkOperationAction, IBulkDryRunResult, IBulkOperationRequest, IBulkOperationStartResponse } from "herp-types";
import type SharedDocumentUser from "../system/sharedDocument/SharedDocumentUser.js";
import type { ISchema } from "../system/schemas/ISchema.js";
import type { BulkOperationDocument } from "../system/bulkOperations/BulkOperationDocument.js";
import type SchemaBase from "../system/schemas/SchemaBase.js";
import type { IGuardRule, IGuardViewer } from "../system/permissions/guardedEntities.js";
import { randomUUID } from "crypto";
import BulkOperationService, { BULK_MAX_HIDS } from "../system/bulkOperations/BulkOperationService.js";
import BulkOperationDocumentService from "../system/bulkOperations/BulkOperationDocument.js";
import { BULK_PATH_DELIMITER } from "../system/bulkOperations/BulkOperationFormSchema.js";
import SystemLogMessageError from "../system/systemLogMessages/SystemLogMessageError.js";
import NotFoundError from "../system/systemLogMessages/NotFoundError.js";
import PermissionError from "../system/permissions/PermissionError.js";
import { omitGeneratedSensitive } from "../system/utils/sensitiveValues.js";
import { applySecretOperations, assertRequiredSecrets, assertSecretsWritable, attachSecretStatuses, collectSecretOperations } from "../system/secrets/contentSecrets.js";
import { sealApiKeySecret } from "../system/secrets/apiKeySecrets.js";
import { writeWithCounters } from "../system/counters/writeWithCounters.js";
import {
    assertOwnCreate,
    assertPrivilegedCreate,
    assertQueryableFilter,
    assertWrite,
    canSeeRow,
    hiddenFieldsByHid,
    identityManagePermission,
    isPrivileged,
    isQueryablePath,
    logIssuedForAnother,
    mayWrite,
    nestedHiddenFieldNames,
    ownerWritablePayload,
    presentablePaths,
    queryableSort,
    readOnlyFields,
    readView,
    revealOnce,
    rowScope,
    ruleFor,
    unqueryablePaths,
    viewerOf,
} from "../system/permissions/guardedEntities.js";
import { redactHistoryChanges } from "../system/permissions/guardedHistory.js";

/**
 * @file Content resolver: permission-checked reading, searching, creating, updating and
 * deleting of records, their history, bulk operations and effective dynamic schemas. An update
 * without a version is the platform's own choice (a workflow's bookkeeping) or a caller's request
 * that only the special permission `Special__content__skipVersion` grants; a create, update or
 * delete that starts no workflow is a caller's request only `Special__content__skipWorkflowTriggering`
 * grants (for the integrator's night sync, whose derived values are rebuilt afterwards). An update
 * that keeps the record's updatedBy/updatedAt (side data an importer writes) is a caller's request
 * only the audit-field override `Special__content__createdFields` grants. A record's
 * label (`_label`) is resolved through the reader's projection, like the record itself. A write
 * judges, validates and stores a record its payload carries populated exactly as that record's
 * hid; no request data is ever staged in the shared Resolver cache (only server code's own builds
 * ask for that, see ISchemaValidationOptions.primeResolver). A write's preparation pass (create,
 * update, bulk preview) gets the payload with every reference as the hid it is stored under. It
 * hands the writer's reader (see recordReaderFor) to the pass, also to the service's own pass behind
 * a delete: a serial's record path reads as the writer reads it (on a stored record, what that read
 * withholds leaves a missing serial missing), while a dynamic document's schema source is read with
 * system context, so a stored record keeps its schema and values (see FieldDynamicDocumentValues).
 * A read populates by level up to MAX_POPULATE_LEVEL: the REST routes refuse more, the reads of
 * server code are clamped to it. A list page gives each row 1 / rows of the populate budgets for
 * expanding records again (by level and by path), so a page spends at most one budget, not one per
 * row. Its labels take no share: a label is bounded by its template, which comes from configuration
 * (see LabelService). Every content route accepts the bundle as a hid or as a name and works with
 * the name, also the filter schema route.
 */

/**
 * How one user reads the records of one content type (see `ContentResolver.readerFor`): the read
 * permission of their roles together with the guarded-entity rules, so every read exit — a list, a
 * single read, the answer of a write, a preview, a timeline entry — shows a record alike.
 */
export interface IContentReader {
    /** The read checker of the type for the user's roles. */
    readonly checker: PermissionChecker;
    /** The user as a viewer of guarded entities (see `viewerOf`). */
    readonly viewer: IGuardViewer;
    /** The guard rule of the type, when it is a guarded system entity. */
    readonly rule: IGuardRule | undefined;
    /**
     * The conditions that keep a query to the rows the user may read: the role's read filter (own
     * grants included), then the owner scope of a guarded entity (`rowScope`). Join them with the
     * query's other conditions so both must hold (`allOf`), so a client condition can only narrow
     * them.
     */
    scope(): Record<string, unknown>;
    /** Whether the user may read the row at all: the role's record filters and the guard's row rule. */
    canSee(values: IValues): boolean;
    /**
     * What the user reads of a loaded record (see `readView`): the field mask of their roles,
     * credentials included, then the guarded-entity projection. A fresh top level, so `_label` and
     * `_can` can be written onto it.
     */
    project(content: IValues | BaseCollection, args?: { populate: Populate }): IValues;
}

/**
 * How one user reads the history of one record — its version list, a reconstructed snapshot and
 * its timeline (see `ContentResolver.historyReaderFor`): as they read the record itself.
 */
export interface IHistoryReader {
    /** Whether the record's history exists for the user: they may read the record. */
    readonly visible: boolean;
    /** A version record with every change to a field the user may not read redacted: its path stays, its values go. */
    projectVersion<T extends object>(version: T): T;
    /** A reconstructed snapshot as the user reads the record (field mask, credentials, guarded fields). */
    projectSnapshot(values: IValues): IValues;
}

/**
 * Audit fields the payload REPLAYS from a source system: present in the
 * payload and different from the persisted record. An echoed value — every
 * form sends the loaded record back — is no replay. References compare by
 * hid, dates by instant.
 */
/**
 * The user a write is attributed to on the content bus: the record's `updatedBy` after the
 * write — the acting user, unless a caller with the createdFields override named another
 * author (an app writing in the asking user's name, an import replaying the source's editor).
 * The versions and the "latest changes" then show that author, like the record itself does.
 */
function attributedActor(written: Record<string, unknown>, user: User): string {
    const author = written.updatedBy ?? written.createdBy;
    if (typeof author === "string" && author) { return author; }
    if (author && typeof author === "object" && "_hid" in author) { return String((author as { _hid: unknown })._hid); }
    return user._hid.toString();
}

function pickReplayedAuditFields(payload: Record<string, unknown>, stored: Record<string, unknown>): Record<string, unknown> {
    // A reference arrives in many shapes (hid string, HerpId, ReferenceValue,
    // bare ObjectId, populated record) — compare the ID part only.
    const replayed: Record<string, unknown> = {};
    for (const key of ["createdBy", "updatedBy"]) {
        const value = payload[key];
        if (value === undefined || value === null) { continue; }
        const current = stored[key];
        const same = current !== undefined && current !== null && hidIdPart(value) === hidIdPart(current);
        if (!same) { replayed[key] = value; }
    }
    for (const key of ["createdAt", "updatedAt"]) {
        const value = payload[key];
        if (value === undefined || value === null) { continue; }
        const incoming = new Date(value as string | number | Date).getTime();
        const current = stored[key];
        const same = current !== undefined && current !== null
            && !Number.isNaN(incoming) && incoming === new Date(current as string | number | Date).getTime();
        if (!same) { replayed[key] = value; }
    }
    return replayed;
}

/**
 * The actions offered on a content type, a bundle and all content: the own actions grant their
 * base action on the user's own records only (see OWN_ACTIONS). A field offers no own action.
 */
const CONTENT_ACTIONS = ["all", "read", "update", "create", "delete", "bulkOperations", ...Object.keys(OWN_ACTIONS)];

/** Above this many filter-matched docs, free-text uses the capped engine-first path (A);
 *  at or below, the engine is restricted to the filtered set for exact results (B). */
const SEARCH_FILTER_THRESHOLD = 1000;
/** Cap on engine-first (A) text matches fetched before Mongo applies the filter. */
const SEARCH_TEXT_CAP = 1000;
/** Rows of one list page whose references resolve at the same time. */
const POPULATE_CONCURRENCY = 10;

/** The special permission a caller needs to ask for an update without a version (`requestedSkipVersion`). */
const SKIP_VERSION_FLAG = "Special__content__skipVersion";

/** The special permission a caller needs to ask for a write that starts no workflow
 *  (`requestedSkipWorkflowTriggering`), checked with the write's action. */
const SKIP_WORKFLOW_TRIGGERING_FLAG = "Special__content__skipWorkflowTriggering";

/**
 * The highest populateLevel a content read takes. The read mask and the credential walk stop at a
 * depth (MAX_VALUE_DEPTH) that a deep level reaches. The REST content routes refuse a higher level
 * (400); apps read content over REST, so they meet the cap there. The reads of server code
 * (workflow nodes) are clamped to it here. The his workflows read at levels 1 and 2. herp-connect
 * sends `populateLevel` (it used to send `populateByLevel`, which the routes dropped); the
 * ordermanagement pricing reads unpopulated.
 */
export const MAX_POPULATE_LEVEL = 5;

/** A content read's populateLevel, clamped to MAX_POPULATE_LEVEL; none stays none. */
function populateLevelOf(level: number | undefined): number | undefined {
    return level ? Math.min(level, MAX_POPULATE_LEVEL) : level;
}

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
            actions: CONTENT_ACTIONS,
        }));

        // Offered for create AND update: the update path replays an editor with the same
        // override (checked with the `update` action there).
        permissionService.register(permissionService.createPermission({
            label: `Permissions to override createdBy and createdAt`,
            type: "allow",
            schema: "Special",
            fields: ["content", "createdFields"],
            actions: ["create", "update"]
        }));

        // The flat literal app manifests declare for the same override (see the check in create).
        permissionService.register(permissionService.createPermission({
            label: `Permissions to override createdBy and createdAt`,
            type: "allow",
            schema: "Special__content__createdFields",
            actions: ["create"]
        }));

        // An update that records no version (the REST `skipVersion` flag, see updateContent): for
        // apps doing bookkeeping writes, such as a record's summary fields, without a version per
        // write. Both shapes like the createdFields override: the role editor's and the flat
        // literal app manifests declare. Seeded on no role.
        permissionService.register(permissionService.createPermission({
            label: `Permissions to update content without recording a version`,
            type: "allow",
            schema: "Special",
            fields: ["content", "skipVersion"],
            actions: ["update"]
        }));
        permissionService.register(permissionService.createPermission({
            label: `Permissions to update content without recording a version`,
            type: "allow",
            schema: SKIP_VERSION_FLAG,
            actions: ["update"]
        }));

        // A create, update or delete that starts no workflow (the REST `skipWorkflowTriggering`
        // flag): for a bulk import whose derived values are rebuilt afterwards on purpose, such as
        // the integrator's night sync. Both shapes, like skipVersion. Seeded on no role.
        permissionService.register(permissionService.createPermission({
            label: `Permissions to write content without starting workflows`,
            type: "allow",
            schema: "Special",
            fields: ["content", "skipWorkflowTriggering"],
            actions: ["create", "update", "delete"]
        }));
        permissionService.register(permissionService.createPermission({
            label: `Permissions to write content without starting workflows`,
            type: "allow",
            schema: SKIP_WORKFLOW_TRIGGERING_FLAG,
            actions: ["create", "update", "delete"]
        }));

        // The administrator grant the installation seeds on the Admin role: PermissionChecker
        // treats it as access to everything, so a role editor must know it by name.
        permissionService.register(permissionService.createPermission({
            label: `Administrator: full access to everything`,
            type: "allow",
            schema: "Special",
            fields: ["admin"],
            actions: ["all"]
        }));

        // The delegable part of administration: create, edit and delete users, roles and tenants
        // (see guardedEntities). Seeded on no role — an administrator hands it out.
        permissionService.register(identityManagePermission());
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
            label: `Permissions for {{t(${schema.entity})}} of bundle {{t(${bundle.name})}}`,
            type: "allow",
            schema: contentTypeOf(bundle.name, schema.entity),
            // `bulkOperations` gates editing MANY entries at once (on top of `update`).
            actions: CONTENT_ACTIONS,
        });

        permissionService.register(permission);

        // The bundle level of the chain: PermissionChecker matches a role's schema as a prefix,
        // so `Content__<bundle>` covers every entity of the bundle.
        permissionService.register(PermissionService.getInstance().createPermission({
            label: `Permissions for all content of bundle {{t(${bundle.name})}}`,
            type: "allow",
            schema: joinType(CONTENT_TYPE_ROOT, bundle.name),
            actions: CONTENT_ACTIONS,
        }));

        eachFieldDeep(schema, (path, fieldName, field) => {
            const permissionPerField = PermissionService.getInstance().createPermission({
                // @todo resolve entity and bundle to put label into the string instead of machine name.
                label: `Permissions for the Field {{t(${field.label})}} {{t(${schema.entity})}} of bundle {{t(${bundle.name})}}`,
                type: "allow",
                schema: contentTypeOf(bundle.name, schema.entity),
                fields: path,
                actions: ["all", "read", "update", "create", "delete"]
            });
    
            permissionService.register(permissionPerField);
        });
    }

    private _getBundleName(bundle: string) {
        return  isHidOfType(bundle, "Bundle") ? BundleService.getInstance().getBundleById(bundle).name : bundle;
    }

    /**
     * Returns all Contents for api endpoints
     * This considers the Permission and later filter selection.
     *
     * @param {User} user
     * @return {*}  {Promise<Array<Content>>}
     * @memberof ContentResolver
     */
    public async findContent(args: {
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
        const populateLevel = populateLevelOf(args.populateLevel);

        const bundleName = this._getBundleName(bundle);

        const roles = await user.getRoles();
        const viewer = viewerOf(user, roles);

        // Check has permission in general
        PermissionService.getInstance().checkPermission(this._readPermission(bundleName, entity), roles, viewer);

        // Guarded system entities (users, roles, keys, sessions, tenants): a viewer who is not
        // privileged lists only their own keys and sessions, and loses the fields reserved for
        // the privileged on every document of the page (see readerFor).
        const reader = this.readerFor({ roles, viewer, bundleName, entity });

        const listed = await this._buildListFilter({ bundle, bundleName, entity, filter: args.filter, q: args.q, sort: args.sort, tenant, reader });
        if (!listed) {
            return { data: [], length: 0 };
        }

        // get all data
        const validationOptions = { validationMode: ValidationMode.saveLoad};
        const populate: Populate = {level: populateLevel, paths: args.populate ? args.populate.map(p => p.split(".")) : undefined};
        const contentList = await ContentService.getInstance().get(bundle, entity, {...args, sort: listed.sort, filter: listed.filter, validationOptions, populate});

        let outputs: IValues[] = contentList.data.map(d => d.cloneValues());

        // populate — the rows are independent, so their reference resolution
        // overlaps (bounded: the Resolver cache dedupes shared references, and
        // a page must not flood the connection pool). Each row's run gets its
        // share of the budgets for expanding records again, so the page spends
        // at most one budget; a share per row keeps each row's answer the same
        // whatever order the rows finish in.
        if (args.populate || populateLevel) {
            const budgetShare = 1 / Math.max(contentList.data.length, 1);
            outputs = await timed("populate", () => mapWithConcurrency(contentList.data, POPULATE_CONCURRENCY, async (content, index) => {
                if (!content) {
                    return outputs[index];
                }
                if (args.populate) {
                    return populateByPath({
                        populate: args.populate,
                        data: content,
                        validationOptions,
                        budgetShare,
                    });
                }
                return populateByLevel({
                    maxLevel: populateLevel,
                    data: content,
                    validationOptions,
                    budgetShare,
                });
            }));
        }

        // Apply permission on content
        outputs = timedSync("permission", () => outputs.map((output) => reader.project(output, { populate })));
        // The status of the secret fields: a read never holds more of a secret.
        await attachSecretStatuses(ContentService.getInstance().getContentSchemaByName(bundle, entity), outputs);

        // The document's label (`_label`), resolved from the entity's reference
        // label template — one label for every client, no template resolution
        // on their side.
        outputs = await timed("label", () => LabelService.getInstance().attachAll(outputs, contentList.data, (values) => reader.project(values), validationOptions));

        return {
            data: outputs,
            length: contentList.length,
        };
    }


    /**
     * The composed query of a content list read: the caller's filter plus the
     * system scopes (not deleted, the active tenant, the caller's read scope —
     * the role's read filter and the owner scope of a guarded entity) and —
     * with a free-text `q` — the search engine's hid restriction, together with
     * the caller's sort without the keys they may not sort by. Undefined when
     * the text search matched nothing: the list is empty then. Shared by the
     * list itself and the hid-only variant, so both see exactly the same
     * records in the same order.
     */
    private async _buildListFilter(args: {
        bundle: string;
        bundleName: string;
        entity: string;
        filter?: IFilter;
        q?: string;
        sort?: IListSort;
        tenant?: string;
        /** How the caller reads the type (`readerFor`). */
        reader: IContentReader;
    }): Promise<{ filter: Filter; sort?: IListSort } | undefined> {
        const { bundle, bundleName, entity, tenant, reader } = args;
        const schemaWithUser = ContentService.getInstance().getContentSchemaByName(bundle, entity);

        // Before anything runs the filter (the search engine included): which rows match a
        // condition, or how they are ordered, would reveal the values the caller cannot read.
        const unqueryable = unqueryablePaths(reader.rule, reader.viewer, schemaWithUser);
        assertQueryableFilter(args.filter?.fields, unqueryable, contentTypeOf(bundleName, entity));

        // Inject tenant filter for tenant-scoped entities. The tenants entity itself
        // has no `tenant` field (avoids self-cycles) and must be queryable across all tenants.
        const isTenantsEntity = bundleName === "system" && entity === "tenants";
        const tenantFilterAddition = (tenant && !isTenantsEntity) ? { tenant: { $eq: tenant } } : {};
        const filterMask: IFilter = {
            _hid: "",
            // The caller's read scope joins every other condition, so a client condition can only
            // narrow what the caller may read: one on the owner field cannot widen the owner scope.
            fields: allOf({
                deleted: {$ne: true},
                ...tenantFilterAddition,
                ...args.filter?.fields ? args.filter.fields : {},
            }, reader.scope()) as IFilter["fields"],
        };
        let filter = FilterService.getInstance().getFilterSchema(schemaWithUser).build(filterMask);

        // Free-text: route only the text match through the search engine, then keep
        // filtering/sorting/pagination on the Mongo path by adding `_hid IN [hits]`.
        if (args.q && args.q.trim()) {
            const searchConfig = EntityService.getInstance().getEntityByName(bundleName, entity)?.values.search as ISchemaSearchConfig | undefined;
            if (searchConfig?.enabled) {
                const textHids = await this._textSearchHids(bundleName, entity, args.q.trim(), filter);
                if (textHids.length === 0) {
                    return undefined;
                }
                // Next to the read scope, which may itself name `_hid` (a user's own record).
                filterMask.fields = allOf(filterMask.fields, { _hid: { $in: textHids } }) as IFilter["fields"];
            } else {
                // Not indexed: keep the legacy Mongo full-text behaviour.
                (filterMask.fields as Record<string, unknown>).$text = { $search: args.q.trim() };
            }
            filter = FilterService.getInstance().getFilterSchema(schemaWithUser).build(filterMask);
        }

        return { filter, sort: queryableSort(args.sort, unqueryable) };
    }

    /**
     * The paths of a type the viewer may neither filter nor sort by (see `unqueryablePaths`): the
     * read-restricted fields of a guarded type and every `sensitive` field. For the reads that do
     * not load the content schema themselves (search, the filter form); without one, only the
     * guarded rule counts.
     */
    private _unqueryablePaths(bundle: string, bundleName: string, entity: string, viewer: IGuardViewer): ReadonlyArray<string> {
        let schema: SchemaBase | undefined;
        try {
            schema = ContentService.getInstance().getContentSchemaByName(bundle, entity);
        } catch {
            schema = undefined;
        }
        return unqueryablePaths(ruleFor(bundleName, entity), viewer, schema);
    }

    /**
     * The hids of every content entry the list query matches — same filter,
     * search, tenant and permission semantics as `findContent`, projected to
     * hids only and capped. Backs "select all matching" in views.
     */
    public async findContentHids(args: {
        user: User,
        bundle: string,
        entity: string,
        filter?: IFilter,
        q?: string,
        sort?: IListSort;
        limit?: number;
        tenant?: string,
    }): Promise<IListResponse<string>> {
        const { user, bundle, entity, tenant } = args;
        const bundleName = this._getBundleName(bundle);

        const roles = await user.getRoles();
        const viewer = viewerOf(user, roles);
        PermissionService.getInstance().checkPermission(this._readPermission(bundleName, entity), roles, viewer);
        const reader = this.readerFor({ roles, viewer, bundleName, entity });

        const listed = await this._buildListFilter({ bundle, bundleName, entity, filter: args.filter, q: args.q, sort: args.sort, tenant, reader });
        if (!listed) {
            return { data: [], length: 0 };
        }

        const limit = Math.min(Math.max(1, args.limit ?? BULK_MAX_HIDS), BULK_MAX_HIDS);
        return ContentService.getInstance().getHids(bundle, entity, { filter: listed.filter, sort: listed.sort, limit });
    }

    /**
     * How a user reads the records of a type: the read permission of their roles (field masks and
     * record filters) together with the rules of a guarded system entity — users, roles, api keys,
     * device sessions and tenants (see guardedEntities). The content API reads through it, and so do
     * the resolvers that answer with content records of their own (timeline plug-ins, the kanban
     * card), so one place decides what a read shows. The version history is judged by the Version
     * permissions instead (see VersionResolver).
     *
     * It decides nothing by throwing. The permission gates stay with the callers (`checkPermission`,
     * `checkPermissionStrict`, `assertWrite`), since what a refusal means differs per call.
     */
    public readerFor(args: { roles: Array<Role>; viewer: IGuardViewer; bundleName: string; entity: string }): IContentReader {
        const { roles, viewer, bundleName, entity } = args;
        const checker = PermissionService.getInstance().permission(this._readPermission(bundleName, entity), roles, viewer);
        const rule = ruleFor(bundleName, entity);
        return {
            checker,
            viewer,
            rule,
            scope: () => allOf(checker.getFilter().fields, rowScope(rule, viewer)),
            canSee: (values) => checker.hasAccessStrict(values) && (!rule || canSeeRow(rule, viewer, values)),
            project: (content, projectArgs) => readView(checker, viewer, content, projectArgs),
        };
    }

    /**
     * How a user reads the history of the record a hid names (see `IHistoryReader`): with the read
     * permission of their roles and the rules of a guarded entity, as a read of the record shows it
     * (see readerFor). The history of a record they may not read — a type they may not read, the
     * role's record filters, another user's api key or device session — does not exist for them,
     * and a change to a field they may not read keeps its path and loses its values. Judged on the
     * record as it is now: a record that is gone counts as readable only where reading the type sets
     * no condition on the row. The Version permissions still decide whether the history is offered
     * at all. Undefined when the hid names no content type: such a history exists for nobody.
     */
    public async historyReaderFor(args: { roles: Array<Role>; viewer: IGuardViewer; parentHid: string }): Promise<IHistoryReader | undefined> {
        const { roles, viewer, parentHid } = args;
        const ref = parseContentHid(parentHid);
        if (!ref?.bundle || !ref.entity) {
            return undefined;
        }
        const { bundle: bundleName, entity } = ref;
        const reader = this.readerFor({ roles, viewer, bundleName, entity });
        let row: IValues | undefined;
        try {
            const loaded = await ContentService.getInstance().getByNameAndId({ bundle: bundleName, entity, id: parentHid });
            row = loaded?.values?._hid ? loaded.cloneValues() : undefined;
        } catch {
            row = undefined;
        }
        const visible = row
            ? reader.canSee(row)
            : reader.checker.hasAccess() === true && Object.keys(reader.scope()).length === 0;
        const hidden = [
            ...reader.checker.getNotPermittedFieldPaths(row ?? { _hid: parentHid }).map((path) => path.join(".")),
            ...hiddenFieldsByHid(parentHid, viewer),
        ];
        return {
            visible,
            projectVersion: (version) => {
                const record = version as { changes?: unknown };
                const changes = redactHistoryChanges(record.changes, hidden);
                return changes === record.changes ? version : { ...version, changes };
            },
            projectSnapshot: (values) => reader.project(values),
        };
    }

    /**
     * How a write's preparation pass reads the records a serial's `{{context(record:…)}}` follows by
     * the written values (see RecordReader): as the writer reads each with a single read, by its
     * type's read permission, record filters and field rules and the rules of a guarded entity (see
     * readerFor). A record they may not read is not read, and a field they may not read is absent:
     * on a create a serial then takes its format's fallback or refuses the create; on a write to a
     * stored record (update, delete, kanban move, bulk) a serial it would fill stays missing. The tenant is no part of it: tenants are no security boundary. Create, update,
     * delete, the kanban move (ViewResolver) and the bulk preview hand it in. A dynamic document's
     * schema source and what that inherits are not read through it, so a stored record keeps its
     * schema and values (see FieldDynamicDocumentValues). A serial entry of their runtime schema
     * is read through it.
     */
    public recordReaderFor(args: { roles: Array<Role>; viewer: IGuardViewer }): RecordReader {
        const { roles, viewer } = args;
        const readers = new Map<string, IContentReader>();
        return (hid, values) => {
            const ref = parseContentHid(hid);
            if (!ref?.bundle || !ref.entity) {
                return undefined;
            }
            const key = `${ref.bundle}\n${ref.entity}`;
            let reader = readers.get(key);
            if (!reader) {
                reader = this.readerFor({ roles, viewer, bundleName: ref.bundle, entity: ref.entity });
                readers.set(key, reader);
            }
            return reader.canSee(values) ? reader.project(values) : undefined;
        };
    }

    /** Reading the entries of a type. */
    private _readPermission(bundleName: string, entity: string) {
        return PermissionService.getInstance().createPermission({
            label: `Read Content {{t(${entity})}}`,
            type: "allow",
            schema: contentTypeOf(bundleName, entity),
            actions: ["read"],
        });
    }

    /** Editing (deleting) many entries at once needs `update` (`delete`) AND
     *  `bulkOperations` — or `all` — on the type. */
    private _bulkPermission(bundleName: string, entity: string, action: BulkOperationAction = "update") {
        return PermissionService.getInstance().createPermission({
            label: `Bulk ${action} on {{t(${entity})}} of bundle {{t(${bundleName})}}`,
            type: "allow",
            schema: contentTypeOf(bundleName, entity),
            actions: [action === "delete" ? "delete" : "update", "bulkOperations"],
        });
    }

    /**
     * The bulk-operation offer of a content type: one block per editable field
     * path with the offered operations as sub-fields (see
     * BulkOperationFormSchema). Fields the role may not update are dropped.
     */
    public async getBulkSchema(args: { user: User, bundle: string, entity: string }): Promise<ISchema> {
        const { user, bundle, entity } = args;
        const bundleName = this._getBundleName(bundle);
        const roles = await user.getRoles();
        const subject = subjectOf(user);
        PermissionService.getInstance().checkPermission(this._bulkPermission(bundleName, entity), roles, subject);

        return populateSchemaWidgets(this._bulkOffer({ roles, subject, bundle, bundleName, entity }));
    }

    /**
     * The bulk form schema of a content type for these roles, without the blocks of the fields
     * they may not update. getBulkSchema serves it to the web, and a bulk run takes only the
     * operations it offers (see bulkOperation).
     */
    private _bulkOffer(args: { roles: Array<Role>, subject: IPermissionSubject, bundle: string, bundleName: string, entity: string }): ISchema {
        const { roles, subject, bundle, bundleName, entity } = args;
        const contentSchema = ContentService.getInstance().getContentSchemaByName(bundle, entity);
        const definition = BulkOperationService.getInstance().getBulkFormSchema(contentSchema).getDefinition();

        // Field-level permissions: drop every block whose path the role may not
        // UPDATE. The checker reads paths off a content object, so probe it with
        // one carrying every offered path. Plain `update` here, like the update
        // itself — a field-level disallow is declared for that action.
        const permissionUpdate = PermissionService.getInstance().createPermission({
            label: `Update Content {{t(${entity})}}`,
            type: "allow",
            schema: contentTypeOf(bundleName, entity),
            actions: ["update"]
        });
        const updateChecker = PermissionService.getInstance().permission(permissionUpdate, roles, subject);
        const blocks = definition.operations.items["fields"] as ISchema;
        const probe: IValues = { _hid: "" };
        for (const key of Object.keys(blocks)) {
            _.set(probe, key.split(BULK_PATH_DELIMITER), true);
        }
        const forbidden = updateChecker.getNotPermittedFieldPaths(probe).map(path => path.join(BULK_PATH_DELIMITER));
        for (const key of Object.keys(blocks)) {
            if (forbidden.some(f => key === f || key.startsWith(f + BULK_PATH_DELIMITER))) {
                delete blocks[key];
            }
        }

        return definition;
    }

    /**
     * Apply the same field operations to many entries — or delete them all
     * (`action: "delete"`). A dry run previews a sample and writes nothing; a
     * real run starts on the server and answers with its id — progress is
     * published on the run's shared document. Every record goes through
     * `updateContent` / `deleteContent`, i.e. the strict per-record permission,
     * masking, validation and event path of a single save or delete.
     */
    public async bulkOperation(args: { user: User, bundle: string, entity: string, request: IBulkOperationRequest, tenant?: string }): Promise<IBulkDryRunResult | IBulkOperationStartResponse> {
        const { user, bundle, entity, request, tenant } = args;
        const bundleName = this._getBundleName(bundle);
        const action: BulkOperationAction = request.action ?? "update";
        const roles = await user.getRoles();
        const viewer = viewerOf(user, roles);
        PermissionService.getInstance().checkPermission(this._bulkPermission(bundleName, entity, action), roles, viewer);

        // Editing many users, roles, keys, sessions or tenants at once is administration: a
        // viewer who is not privileged for the type is refused before any preview (the per-record
        // path of a real run would refuse each foreign record anyway).
        const reader = this.readerFor({ roles, viewer, bundleName, entity });
        if (reader.rule && !isPrivileged(reader.rule, reader.viewer)) {
            throw new PermissionError(this._bulkPermission(bundleName, entity, action));
        }

        const service = BulkOperationService.getInstance();
        service.assertRequest(request);
        // A run takes only what the bulk form offers this caller. A path or an operation the form
        // does not show is refused before any record is read.
        if (action === "update") {
            const offer = this._bulkOffer({ roles, subject: viewer, bundle, bundleName, entity });
            service.assertOffered(offer.operations.items["fields"] as ISchema, request.operations ?? []);
        }

        // Only entries of THIS type — a foreign hid would address the wrong collection.
        const expectedPrefix = `${contentTypeOf(bundleName, entity)}.`;
        for (const hid of request.hids) {
            if (typeof hid !== "string" || !hid.startsWith(expectedPrefix)) {
                throw new SystemLogMessageError({ message: `The entry ${String(hid)} does not belong to ${bundleName}/${entity}`, category: "validation" });
            }
        }
        const hids = [...new Set(request.hids)];

        if (request.dryRun) {
            // Each record is judged as stored, as the real run judges it (updateContent,
            // deleteContent): one the caller may not change is listed as an error, and one they
            // may not read shows nothing, whatever the change would make of it. The preview shows
            // the records as the caller reads them (see readerFor); credentials the service strips
            // itself.
            const writePermission = PermissionService.getInstance().createPermission({
                label: `Permissions for the Content {{t(${entity})}} of bundle {{t(${bundleName})}}`,
                type: "allow",
                schema: contentTypeOf(bundleName, entity),
                actions: [action === "delete" ? "delete" : "update"],
            });
            return service.dryRun({
                bundle, entity, hids, action, operations: request.operations, sample: request.sample,
                admit: (stored) => { PermissionService.getInstance().checkPermissionStrict(writePermission, roles, stored, viewer); },
                project: (values, stored) => reader.canSee(stored) ? reader.project(values) : {},
                readRecord: this.recordReaderFor({ roles, viewer }),
            });
        }

        // updateContent / deleteContent answer undefined (instead of throwing) for an entry of another tenant.
        const assertHandled = (result: unknown) => {
            if (result === undefined) {
                throw new SystemLogMessageError({ message: "The entry belongs to another tenant", category: "permission" });
            }
        };

        return service.run({
            runId: request.runId ?? randomUUID(),
            bundle: bundleName,
            entity,
            actor: user._hid.toString(),
            hids,
            action: action === "delete"
                ? {
                    kind: "delete",
                    remove: async (id) => assertHandled(await this.deleteContent({ user, bundle, entity, id, tenant })),
                }
                : {
                    kind: "update",
                    operations: request.operations ?? [],
                    update: async (id, patch) => assertHandled(await this.updateContent({ user, bundle, entity, id, content: patch as Partial<IContent>, tenant })),
                },
        });
    }

    /**
     * Join the live document of a bulk run. Gated by the same permission as
     * starting one, on the run's own type. The joining observer is seeded with
     * the run's current state, so joining after the run started loses nothing.
     */
    public async joinBulkOperationDocument(user: User, runId: string): Promise<{ room: BulkOperationDocument; userDoc: SharedDocumentUser }> {
        const documents = BulkOperationDocumentService.getInstance();
        const run = documents.getRun(runId);
        if (!run) {
            throw new NotFoundError({ message: `No bulk operation with the id ${runId}` });
        }
        const roles = await user.getRoles();
        PermissionService.getInstance().checkPermission(this._bulkPermission(run.bundle, run.entity, run.action), roles, subjectOf(user));

        const room = documents.getOrCreate(runId);
        room.setInitialDocument(JSON.parse(JSON.stringify(run)));
        const userDoc = await room.join(user);
        return { room, userDoc };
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
     *
     * The free text can be restricted to attribute paths (`searchOn`, only those the viewer may
     * read — a restriction that leaves none answers empty rather than searching everything),
     * require every query word (`matchAllWords`), and return each hit's relevance (`withScore`,
     * cut off by `minScore`).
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
        /** Per-type page size: interleaved hits and a total per type instead of one ranked page (see SearchCommonQuery). */
        perType?: number;
        /** Attribute paths (leaf paths) the free text is matched in; every searchable attribute when absent. */
        searchOn?: Array<string>;
        /** Every query word must match; by default the engine drops trailing words until something matches. */
        matchAllWords?: boolean;
        /** Hits whose relevance (0..1) is below this are left out. */
        minScore?: number;
        /** Return each hit's relevance (0..1) as `_score`. */
        withScore?: boolean;
    }): Promise<SearchResult & { displays?: Record<string, string> }> {
        const roles = await args.user.getRoles();
        const viewer = viewerOf(args.user, roles);
        const targets = args.types?.length ? args.types.map(this._parseTypeKey) : this._allSearchEnabledTypes();

        const typeQueries: SearchTypeQuery[] = [];
        const displays: Record<string, string> = {};
        // Every path the viewer may not query on one of the searched types: highlight, facets and
        // sort apply to all of them alike.
        const blocked: string[] = [];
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
            // Ask the reader's checker (not PermissionService.checkPermission,
            // which throws on no access): a type the user cannot read is silently
            // skipped so a cross-type search never leaks which types exist.
            const reader = this.readerFor({ roles, viewer, bundleName: bundle, entity });
            if (!reader.checker.hasAccess()) {
                continue;
            }

            // Scope by tenant only where the entity is tenant-scoped: an entity opting out via
            // `disableTenantScope` (the tenants entity itself among them) carries no `tenant`
            // attribute in its index documents, so filtering on it would drop every hit. Unlike
            // the Mongo path this filter reaches the engine verbatim — nothing builds it against
            // the schema and silently removes the unknown field.
            const tenantScoped = (entityDefinition?.values as { disableTenantScope?: boolean } | undefined)?.disableTenantScope !== true;
            const tenantAddition = (args.tenant && tenantScoped) ? { tenant: { $eq: args.tenant } } : {};
            // Same as a list read: no condition on a value the viewer cannot read of this type.
            const unqueryable = this._unqueryablePaths(bundle, bundle, entity, viewer);
            assertQueryableFilter(args.filter?.fields, unqueryable, contentTypeOf(bundle, entity));
            blocked.push(...unqueryable);
            const filter = {
                // The role's read filter and, on owner-scoped guarded entities, only the viewer's
                // own rows (see readerFor), next to every condition of the caller.
                fields: allOf({ ...tenantAddition, ...(args.filter?.fields ?? {}) }, reader.scope()),
            };
            typeQueries.push({ bundle, entity, filter: filter as unknown as SearchTypeQuery["filter"] });
        }

        // A highlight returns the indexed text of its path and a facet its values, so neither may
        // reach a value the viewer cannot read; nor may the order (see `presentablePaths`), nor the
        // paths the free text is matched in (a hit would tell the field's value apart).
        const nestedHidden = nestedHiddenFieldNames(viewer, (type) => SchemaService.getInstance().getSchemaGeneric(type));
        const sortable = new Set(presentablePaths(args.sort?.map((entry) => entry.field), blocked, nestedHidden));
        const sort = args.sort?.filter((entry) => sortable.has(entry.field));
        const searchOn = args.searchOn?.length ? presentablePaths(args.searchOn, blocked, nestedHidden) : undefined;
        if (searchOn && searchOn.length === 0) {
            // Every requested path was left out: never fall back to the unrestricted search.
            return { hits: [], total: 0, page: args.page ?? 1 };
        }
        const result = await SearchService.getInstance().search(typeQueries, {
            q: args.q,
            sort: sort?.length ? sort : undefined,
            page: args.page,
            limit: args.limit,
            highlight: presentablePaths(args.highlight, blocked, nestedHidden),
            facets: presentablePaths(args.facets, blocked, nestedHidden),
            perType: args.perType,
            searchOn,
            matchAllWords: args.matchAllWords,
            // The engine refuses a threshold outside 0..1 (and the failure would read as no hits).
            minScore: args.minScore === undefined ? undefined : Math.min(1, Math.max(0, args.minScore)),
            withScore: args.withScore,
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

        // Only the hids of the filtered set matter here — a projection, not a
        // page of fully built and validated records.
        const probe = await ContentService.getInstance().getHids(bundle, entity, { filter, limit: SEARCH_FILTER_THRESHOLD });
        if (probe.length <= SEARCH_FILTER_THRESHOLD) {
            const mHids = probe.data;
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
            const bundle = isHidOfType(bundleId, "Bundle")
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
    public async getContentById(args: {
        user: User,
        bundle: string,
        entity: string,
        id: string,
        populate?: Array<string>,
        populateLevel?: number,
        tenant?: string,
    }): Promise<IValues> {
        const {user, bundle, entity, id, tenant} = args;
        const populateLevel = populateLevelOf(args.populateLevel);
        const bundleName = this._getBundleName(bundle);
        const populate: Populate = {level: populateLevel, paths: args.populate ? args.populate.map(p => p.split(".")) : undefined};

        const permissionRead = PermissionService.getInstance().createPermission({
            label: `Permissions for the Content {{t(${entity})}} of bundle {{t(${bundle})}}`,
            type: "allow",
            schema: contentTypeOf(bundleName, entity),
            actions: ["read"]
        });

        const roles = await user.getRoles();
        const viewer = viewerOf(user, roles);

        const fetchedContent = await ContentService.getInstance().getByNameAndId({bundle: bundleName, entity, id});

        // Check has permission in general
        PermissionService.getInstance().checkPermissionStrict(permissionRead, roles, fetchedContent, viewer);

        // Tenant scope check — content must belong to the request's tenant.
        // Skip for the tenants entity itself (no tenant field there).
        const isTenantsEntity = bundleName === "system" && entity === "tenants";
        if (fetchedContent && tenant && !isTenantsEntity) {
            const contentTenant = (fetchedContent.values as any).tenant?.toString?.() ?? (fetchedContent.values as any).tenant;
            if (contentTenant && contentTenant !== tenant) {
                return undefined as unknown as IValues;
            }
        }

        // Guarded system entities: another user's key or session does not exist for a viewer who
        // is not privileged (see guardedEntities).
        const reader = this.readerFor({ roles, viewer, bundleName, entity });
        if (fetchedContent && reader.rule && !canSeeRow(reader.rule, reader.viewer, fetchedContent.values)) {
            return undefined;
        }

        if (fetchedContent) {
            let output: IValues = fetchedContent.cloneValues();
            if (args.populate) {
                output = await timed("populate", () => populateByPath({
                    populate: args.populate,
                    data: fetchedContent,
                    validationOptions: {validationMode: ValidationMode.saveRead},
                }));
            }

            if (populateLevel) {
                output = await timed("populate", () => populateByLevel({
                    maxLevel: populateLevel,
                    data: fetchedContent,
                    validationOptions: { validationMode: ValidationMode.saveRead }
                }));
            }


            // Apply permission on content: the role's field mask, then what the viewer may not read
            // of guarded entities (other users' roles, role permissions) at any depth.
            const result = timedSync("permission", () => reader.project(output, { populate }));
            await attachSecretStatuses(fetchedContent.schema, [result]);
            result._can = this._capabilities({ record: fetchedContent, roles, bundleName, entity, reader });

            // The document's label (`_label`), see getContents.
            return timed("label", () => LabelService.getInstance().attach(result, fetchedContent, (values) => reader.project(values), { validationMode: ValidationMode.saveRead }));
        }
        return undefined;
    }

    /**
     * The per-record capabilities of a read (`_can`), for button and field gating in the client.
     * Evaluated against the record's CURRENT state via hasAccessStrict, so a filter-based disallow
     * (e.g. no update once done==true) is reflected before the user even edits — matching the
     * server-side update gate — and against the rule of a guarded entity (see guardedEntities).
     *
     * `readOnlyFields` lists the fields of a record the viewer may change but whose change an update
     * would drop: the field-level update denies of the roles (the paths updateContent omits from a
     * payload) and what a guarded rule keeps from the viewer (on their own user record, everything
     * but the profile fields). A form renders them read-only. Absent when nothing applies, and when
     * the whole record is read-only anyway. updateContent judges a deny's filter on the payload, and
     * a form sends back the record as the viewer reads it — so the denies are judged on that readable
     * record here too, never on the stored one: a filter on a value the viewer cannot read must
     * neither show through this list nor mark a field the server would accept.
     */
    private _capabilities(args: { record: Content; roles: Array<Role>; bundleName: string; entity: string; reader: IContentReader }): IRecordCapabilities {
        const { record, roles, bundleName, entity, reader } = args;
        const checkerFor = (action: "update" | "delete"): PermissionChecker => PermissionService.getInstance().permission(
            PermissionService.getInstance().createPermission({
                label: `Content ${action}`,
                type: "allow",
                schema: contentTypeOf(bundleName, entity),
                actions: [action],
            }),
            roles,
            reader.viewer,
        );
        const updateChecker = checkerFor("update");
        const canUpdate = updateChecker.hasAccessStrict(record) && mayWrite(reader.rule, reader.viewer, "update", record.values);
        const canDelete = checkerFor("delete").hasAccessStrict(record) && mayWrite(reader.rule, reader.viewer, "delete", record.values);
        const capabilities: IRecordCapabilities = { update: canUpdate, delete: canDelete };

        if (canUpdate) {
            const denied = updateChecker.getNotPermittedFieldPaths(reader.project(record)).map((path) => path.join("."));
            const guarded = readOnlyFields(reader.rule, reader.viewer, record.values, Object.keys(record.schema?.fields ?? {}));
            const readOnly = _.uniq([...denied, ...guarded]);
            if (readOnly.length > 0) {
                capabilities.readOnlyFields = readOnly;
            }
        }
        return capabilities;
    }


    /**
     * Creates a Content with user context
     *
     * @param {IContent} content
     * @param {User} user
     * @return {*}  {Promise<Content>}
     * @memberof ContentResolver
     */
    public async createContent(args: {
        user: User, bundle: string, entity: string, content: IContent, tenant?: string,
        /** A caller's request to start no workflow for this create (REST `?skipWorkflowTriggering=true`),
         *  honoured only for holders of the special permission (see _assertSkipWorkflowTriggering). */
        requestedSkipWorkflowTriggering?: boolean,
    }): Promise<IValues> {
        const {user, bundle, entity, content, tenant, requestedSkipWorkflowTriggering} = args;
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
            label: `Permissions for the Content {{t(${entity})}} of bundle {{t(${bundleName})}}`,
            type: "allow",
            schema: contentTypeOf(bundleName, entity),
            actions: ["create"]
        });

        // The audit-field override is granted by either role-permission shape:
        // the canonical `{schema: "Special", fields: ["content", "createdFields"]}`,
        // which the checker reads as its flag `Special__content__createdFields`
        // (specialFlagSchema) and counts only for this exact check with a matching
        // action, never as a wildcard for other checks (only an allowed admin
        // grant covers everything), and the flat schema literal
        // `Special__content__createdFields` that app manifests declare (matched
        // via the checker's schema-prefix regex, like `Content__<bundle>` matches
        // `Content__<bundle>__<entity>`).
        const permissionOverrideCreatedFields = PermissionService.getInstance().createPermission({
            label: `Permissions to override the audit fields (createdBy/createdAt/updatedBy/updatedAt)`,
            type: "allow",
            schema: `Special__content__createdFields`,
            actions: ["create"]
        });

        const roles = await user.getRoles();
        const viewer = viewerOf(user, roles);
        
        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionCreate, roles, content, viewer);
        if (requestedSkipWorkflowTriggering) {
            this._assertSkipWorkflowTriggering("create", roles, content, viewer);
        }

        // Guarded system entities: only the privileged create users, roles and tenants — checked
        // here, before the users proxy below creates a personal role — and an api key belongs to
        // its creator (a payload naming another owner is refused; administrators may issue one),
        // who cannot open it to herp Cloud themselves (a payload setting a privileged field is
        // refused). A generated credential is never chosen by the client: a supplied value is
        // dropped and the field generates it (see sensitiveValues).
        const rule = ruleFor(bundleName, entity);
        assertWrite(rule, viewer, "create");
        this._assertDeletedChange({ bundleName, entity, roles, viewer, payload: content });

        const schema = ContentService.getInstance().getContentSchemaByName(bundle, entity);
        // A record the payload carries populated is written as its hid, before the permission mask
        // and the build: the write mask and the reference field's own checks (an allowed type) then
        // judge it exactly as they judge the hid, so a populated value never changes what is written
        // (see referencesAsHids). Staging is not the reason: no write build stages anything.
        const guardedContent = omitGeneratedSensitive(schema, assertPrivilegedCreate(rule, viewer, assertOwnCreate(rule, viewer, referencesAsHids(schema, content))));

        // Enforce field-level create permissions for every user: strip fields
        // the user may not write. If a stripped field is required, the
        // schema.build below throws — that is the intended "partial write
        // access" error.
        const permittedContent = permissionChecker.applyPermissionOnContent(guardedContent);
        // Re-apply the tenant AFTER field-level permission stripping: the injected
        // `tenant` field is protected, so a plain (non-admin) role loses it in
        // applyPermissionOnContent — but it is request context set by the server,
        // never user data, and must reach the write regardless of the caller's
        // field permissions.
        if (!isTenantsEntity) {
            permittedContent.tenant = tenant;
        }

        // Secret fields hold no value in the record: their operations run after the write. A set
        // is refused up front when the store cannot take it, so no record is left without it.
        const secretOperations = collectSecretOperations(schema, permittedContent);
        assertRequiredSecrets(schema, permittedContent, secretOperations);
        await assertSecretsWritable(secretOperations);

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
        const payload = overrideDatePermissionChecker.hasAccessStrict(content)
            ? { ...audit, ...permittedContent } // payload wins → keeps original author/timestamps
            : { ...permittedContent, ...audit }; // audit wins → acting user + now

        // The asynchronous preparation pass runs before the synchronous validation: fields whose
        // schema is resolved at runtime need it, and generated values (serials, counter defaults)
        // draw their counter numbers there. A create that fails gives the numbers back, one that
        // hits a taken counter value draws again (writeWithCounters).
        // The pass follows what the record will store: it gets the payload with every reference as
        // its stored hid (a reference of a type its field does not take is refused here, 400), and
        // reads a serial's record path through the writer's reader (a dynamic document's source
        // with system context, so a stored record keeps its schema and values). The
        // build gets the payload itself, so a reference field still reports a hid of another type
        // before it stores it as its own (FieldReference).
        const preparable = referencesAsStored(schema, payload);
        const readRecord = this.recordReaderFor({ roles, viewer });
        const contentCreated = await writeWithCounters(
            `${bundleName}/${entity}`,
            () => schema.prepare(preparable, undefined, { allocateCounters: true, readRecord }),
            async (prepared) => {
                const contentToCreate = schema.build(payload, undefined, { prepared });
                // Special case for user creation -> Proxy information to UserService
                if (contentToCreate.bundle.toString() === "Bundle.60225c7f7b6d3248e45a5f00" && contentToCreate.entity === "users") {
                    return await UserService.getInstance().createUser(contentToCreate.cloneValues() as IUser);
                }
                return await ContentService.getInstance().create(contentToCreate);
            },
        );

        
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
            actor: attributedActor(contentCreated.values as unknown as Record<string, unknown>, user),
            tenant,
            ...(requestedSkipWorkflowTriggering ? { skipWorkflowTriggering: true } : {}),
        });

        // An api key issued for another user is recorded; the creator receives the generated
        // secret this one time (`_revealOnce`), every later read masks it.
        logIssuedForAnother(rule, viewer, contentCreated.values);
        await applySecretOperations(contentToReturn._hid.toString(), secretOperations, user._hid.toString());
        // An api key's generated secret moves into the secret store; this response still reveals it once.
        if (bundleName === "system" && entity === "userApiKeys") {
            await sealApiKeySecret(contentToReturn._hid.toString(), contentCreated.values.secret);
        }
        const output = this.readerFor({ roles, viewer, bundleName, entity }).project(contentToReturn);
        await attachSecretStatuses(schema, [output]);
        return revealOnce(rule, output, contentCreated.values);
    }

    /**
     * Update a Content with user context
     *
     * @param {IContent} content
     * @param {User} user
     * @return {*}  {Promise<Content>}
     * @memberof ContentResolver
     */
    public async updateContent(args: {
        user: User, bundle: string, entity: string, id: string, content: Partial<IContent>, tenant?: string,
        /** Record no version for this write (see IContentEvent.skipVersion) — for bookkeeping a
         *  workflow writes back, never for an edit a user made. Trusted: set by the platform's own
         *  callers (a workflow's Update node), never from a request. */
        skipVersion?: boolean,
        /** A caller's request to record no version for this write (REST `?skipVersion=true`):
         *  honoured only when the user holds `Special__content__skipVersion` with `update`,
         *  refused with a PermissionError otherwise. */
        requestedSkipVersion?: boolean,
        /** A caller's request to start no workflow for this update (REST `?skipWorkflowTriggering=true`),
         *  honoured only for holders of the special permission (see _assertSkipWorkflowTriggering). */
        requestedSkipWorkflowTriggering?: boolean,
        /** A caller's request to leave the record's updatedBy/updatedAt as they are (REST
         *  `?keepAuditFields=true`) — side data an importer writes onto a record is no edit of it.
         *  Honoured only for holders of `Special__content__createdFields` with `update`, refused
         *  with a PermissionError otherwise. A replayed value in the payload still wins. */
        requestedKeepAuditFields?: boolean,
    }): Promise<IValues> {
        const {user, bundle, entity, id, content, tenant, requestedSkipVersion, requestedSkipWorkflowTriggering, requestedKeepAuditFields} = args;
        const bundleName = this._getBundleName(bundle);
        const permissionUpdate = PermissionService.getInstance().createPermission({
            label: `Permissions for the Content {{t(${entity})}} of bundle {{t(${bundleName})}}`,
            type: "allow",
            schema: contentTypeOf(bundleName, entity),
            actions: ["update"]
        });

        // Checked in the flat shape (like the createdFields override): a role entry in the role
        // editor's `Special` shape is read as this flag, and no other grant — `Content: all`
        // included — covers it; only an allowed administrator grant does.
        const permissionSkipVersion = PermissionService.getInstance().createPermission({
            label: `Permissions to update content without recording a version`,
            type: "allow",
            schema: SKIP_VERSION_FLAG,
            actions: ["update"]
        });

        // Same override as in createContent (both role-permission shapes, see
        // there), checked with `update`: a grant holding only `create` does not
        // cover it. Holders replay the original editor/timestamps from a source
        // system instead of being stamped as `updatedBy`.
        const permissionOverrideCreatedFields = PermissionService.getInstance().createPermission({
            label: `Permissions to override the audit fields (createdBy/createdAt/updatedBy/updatedAt)`,
            type: "allow",
            schema: `Special__content__createdFields`,
            actions: ["update"]
        });

        const roles = await user.getRoles();
        const viewer = viewerOf(user, roles);

        const loadedContent = await ContentService.getInstance().getByNameAndId({bundle, entity, id, validationOptions: { validationMode: ValidationMode.saveLoad}});

        // Gate the update on the CURRENT persisted record, not on the incoming
        // payload: a filter-based `disallow` (e.g. "deny update once done==true")
        // must be evaluated against the record's real state. Checking the payload
        // let a client bypass the deny by simply omitting the filtered field. An
        // own grant (updateOwn) is judged on the stored owner the same way.
        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionUpdate, roles, loadedContent, viewer);

        // A caller asking for no version is refused before anything is written unless they hold
        // the special permission; the platform's own skipVersion needs none.
        if (requestedSkipVersion) {
            PermissionService.getInstance().checkPermissionStrict(permissionSkipVersion, roles, loadedContent, viewer);
        }
        if (requestedSkipWorkflowTriggering) {
            this._assertSkipWorkflowTriggering("update", roles, loadedContent, viewer);
        }
        // Keeping the audit fields replays the stored ones, so it needs the override as well.
        if (requestedKeepAuditFields) {
            PermissionService.getInstance().checkPermissionStrict(permissionOverrideCreatedFields, roles, loadedContent, viewer);
        }
        const skipVersion = args.skipVersion === true || requestedSkipVersion === true;

        // Tenant scope check — only content from the active tenant may be updated.
        const isTenantsEntity = bundleName === "system" && entity === "tenants";
        if (loadedContent && tenant && !isTenantsEntity) {
            const contentTenant = (loadedContent.values as any).tenant?.toString?.() ?? (loadedContent.values as any).tenant;
            if (contentTenant && contentTenant !== tenant) {
                return undefined as unknown as IValues;
            }
        }

        // Guarded system entities: a viewer who is not privileged writes only their own row, and
        // on it only the owner-writable fields (on users: realName, password, language, avatar).
        const rule = ruleFor(bundleName, entity);
        assertWrite(rule, viewer, "update", loadedContent?.values);
        this._assertDeletedChange({ bundleName, entity, roles, viewer, payload: content, stored: loadedContent });

        // Field-level masking stays on the PAYLOAD (which fields the user may
        // write) but must NOT re-run the record-state gate above — otherwise
        // legitimately transitioning the record into the filtered state (e.g.
        // setting done=true to close it) would be stripped. `getNotPermittedFieldPaths`
        // ignores field-less filter permissions, so only true field-level
        // disallows mask here; the record-state deny is enforced by the gate above.
        // A record the payload carries populated is written as its hid, before the permission mask
        // and the build: a populated reference to a record the writer may not read would otherwise
        // be dropped by the mask, while the same hid is written (see referencesAsHids).
        const schema = ContentService.getInstance().getContentSchemaByName(bundle, entity);
        const payload = referencesAsHids(schema, content);
        const forbiddenPaths = permissionChecker.getNotPermittedFieldPaths(payload);
        const contentToUpdateWithPermission = ownerWritablePayload(rule, viewer, _.omit(payload, forbiddenPaths.map(p => p.join("."))) as Partial<IContent>);

        // Generate content to update. Without the override below the audit fields are the
        // server's: a createdBy or createdAt in the payload is dropped and the stored ones stay.
        // createdBy names the owner own grants (readOwn, updateOwn, deleteOwn) reach a record by,
        // so a client may neither hand a record to someone else nor take one over.
        let contentToUpdate = {..._.omit(contentToUpdateWithPermission, ["createdBy", "createdAt"]) as IContent, updatedBy: user.values, updatedAt: new Date()};

        // With the override permission a REPLAYED audit value wins: supplied
        // updatedBy/updatedAt (and createdBy/createdAt riding in the payload)
        // that DIFFER from the persisted ones survive instead of being stamped
        // with the acting user / now. This lets the integrator replay the
        // original editor and save timestamp from the source system (e.g.
        // AvERP). A payload that merely echoes the persisted audit values is
        // no override — every form sends the loaded record back, and an
        // admin's own edits must still bump updatedAt/updatedBy. Fields
        // missing from the payload fall back to the acting-user stamp too,
        // or to the stored values when the caller asked to keep them.
        const overrideDatePermissionChecker = PermissionService.getInstance().permission(permissionOverrideCreatedFields, roles);
        if (overrideDatePermissionChecker.hasAccessStrict(content)) {
            const stored = loadedContent.values as unknown as Record<string, unknown>;
            const replayed = pickReplayedAuditFields(contentToUpdateWithPermission as Record<string, unknown>, stored);
            const stamp = requestedKeepAuditFields
                ? {updatedBy: stored.updatedBy ?? user.values, updatedAt: stored.updatedAt ?? new Date()}
                : {updatedBy: user.values, updatedAt: new Date()};
            contentToUpdate = {...contentToUpdateWithPermission, ...stamp, ...replayed} as typeof contentToUpdate;
        }

        // perform the update with a schema. Preparation and the sub-schema cache
        // are shared with ContentService.update below, so the whole REST update
        // resolves each runtime schema source once and builds each sub-schema once.
        const schemaCache = new SchemaCache();
        // Taken from what the caller may write, without the audit stamps (see createContent).
        const secretOperations = collectSecretOperations(schema, contentToUpdateWithPermission as IValues);
        await assertSecretsWritable(secretOperations);
        // The pass draws counter numbers for generated values still missing (a new entry of a
        // multiple, a record stored before its serial field existed); a failed update gives them
        // back (writeWithCounters). It follows what the record will store, a serial's record path as
        // the writer reads it (see createContent). It is a pass for a stored record: a serial whose
        // path reaches what that read withholds stays missing, and the update goes through.
        const preparable = referencesAsStored(schema, contentToUpdate);
        const readRecord = this.recordReaderFor({ roles, viewer });
        const updatedContent = await writeWithCounters(
            `${bundleName}/${entity}`,
            () => schema.prepare(preparable, loadedContent.values, { allocateCounters: true, readRecord, existingRecord: true }),
            async (prepared) => {
                const contentUpdateData = schema.build(contentToUpdate, loadedContent.values, { prepared, schemaCache });
                // perform the update and getting the complete data without handling permission back
                return await ContentService.getInstance().update(id, contentUpdateData, { prepared, schemaCache });
            },
        );
        await applySecretOperations(updatedContent._hid.toString(), secretOperations, user._hid.toString());
        const contentToReturnWithPermission = this.readerFor({ roles, viewer, bundleName, entity }).project(updatedContent);
        await attachSecretStatuses(schema, [contentToReturnWithPermission]);

        // Trigger events over Socket. `payload.data` carries before/after so
        // the Versions module can compute the field-level diff.
        emitContentEvent({
            action: "update",
            bundle: bundleName,
            entity,
            hid: updatedContent._hid.toString(),
            before: loadedContent.cloneValues(),
            after: updatedContent.cloneValues(),
            actor: attributedActor(updatedContent.values as unknown as Record<string, unknown>, user),
            tenant,
            ...(skipVersion ? { skipVersion: true } : {}),
            ...(requestedSkipWorkflowTriggering ? { skipWorkflowTriggering: true } : {}),
        });
        return contentToReturnWithPermission;
    }


    /**
     * `deleted` is a herp system field. A write that changes it deletes a record or brings it back,
     * so a create or an update may change it only when the writer may delete the record. That is
     * the same check as in deleteContent. A payload that sends back the stored value changes
     * nothing and needs no right, because every form sends the loaded record back. Any other value
     * counts as a change, also one like "true". Filters and sorts on `deleted` are not affected.
     */
    private _assertDeletedChange(args: { bundleName: string, entity: string, roles: Array<Role>, viewer: IGuardViewer, payload: Partial<IContent>, stored?: Content }): void {
        const { bundleName, entity, roles, viewer, payload, stored } = args;
        if (!Object.prototype.hasOwnProperty.call(payload, "deleted")) {
            return;
        }
        const sent = (payload as Record<string, unknown>).deleted;
        const storedDeleted = (stored?.values as Record<string, unknown> | undefined)?.deleted === true;
        const echo = storedDeleted ? sent === true : sent === false || sent === null || sent === undefined;
        if (echo) {
            return;
        }
        const permissionDelete = PermissionService.getInstance().createPermission({
            label: `Permissions for the Content {{t(${entity})}} of bundle {{t(${bundleName})}}`,
            type: "allow",
            schema: contentTypeOf(bundleName, entity),
            actions: ["delete"]
        });
        PermissionService.getInstance().checkPermissionStrict(permissionDelete, roles, stored ?? payload, viewer);
        assertWrite(ruleFor(bundleName, entity), viewer, "delete", stored?.values);
    }

    /**
     * Refuses a caller's request to start no workflow for a write (`requestedSkipWorkflowTriggering`)
     * unless they hold `Special__content__skipWorkflowTriggering` with the write's action. Checked
     * before anything is written, in the flat shape like skipVersion: a role editor's entry in the
     * `Special` shape is read as this flag, and no other grant except an allowed administrator
     * grant covers it.
     */
    private _assertSkipWorkflowTriggering(action: "create" | "update" | "delete", roles: Array<Role>, record: IValues | BaseCollection, viewer: IGuardViewer): void {
        const permission = PermissionService.getInstance().createPermission({
            label: `Permissions to write content without starting workflows`,
            type: "allow",
            schema: SKIP_WORKFLOW_TRIGGERING_FLAG,
            actions: [action],
        });
        PermissionService.getInstance().checkPermissionStrict(permission, roles, record, viewer);
    }

    public async deleteContent(args: {
        user: User, bundle: string, entity: string, id: string, tenant?: string,
        /** A caller's request to start no workflow for this delete (REST `?skipWorkflowTriggering=true`),
         *  honoured only for holders of the special permission (see _assertSkipWorkflowTriggering). */
        requestedSkipWorkflowTriggering?: boolean,
    }): Promise<IValues> {
        const {user, bundle, entity, id, tenant, requestedSkipWorkflowTriggering} = args;
        const bundleName = this._getBundleName(bundle);
        const permissionDelete = PermissionService.getInstance().createPermission({
            label: `Permissions for the Content {{t(${entity})}} of bundle {{t(${bundle})}}`,
            type: "allow",
            schema: contentTypeOf(bundleName, entity),
            actions: ["delete"]
        });

        const roles = await user.getRoles();
        const viewer = viewerOf(user, roles);

        const loadedContent = await ContentService.getInstance().getByNameAndId({bundle, entity, id, validationOptions: { validationMode: ValidationMode.saveLoad}});
        PermissionService.getInstance().checkPermissionStrict(permissionDelete, roles, loadedContent, viewer);
        if (requestedSkipWorkflowTriggering) {
            this._assertSkipWorkflowTriggering("delete", roles, loadedContent, viewer);
        }

        // Guarded system entities: users, roles and tenants are deleted by the privileged only,
        // keys and sessions also by their owner (see guardedEntities).
        const rule = ruleFor(bundleName, entity);
        assertWrite(rule, viewer, "delete", loadedContent?.values);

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

        // perform the update and getting the complete data without handling permission back. The
        // service's own preparation pass generates what the record still misses (a serial stored
        // before its field existed) from what the deleter reads (see recordReaderFor), or leaves it
        // missing when their read withholds what it needs: the delete goes through either way.
        const updatedContent = await ContentService.getInstance().update(id, contentUpdateData, { readRecord: this.recordReaderFor({ roles, viewer }) });
        const contentToReturnWithPermission = this.readerFor({ roles, viewer, bundleName, entity }).project(updatedContent);


        // Trigger events over Socket. `payload.data` carries before/after so
        // the Versions module records the delete with the prior values.
        emitContentEvent({
            action: "delete",
            bundle: bundleName,
            entity,
            hid: updatedContent._hid.toString(),
            before: loadedContent.cloneValues(),
            after: updatedContent.cloneValues(),
            actor: attributedActor(updatedContent.values as unknown as Record<string, unknown>, user),
            tenant,
            ...(requestedSkipWorkflowTriggering ? { skipWorkflowTriggering: true } : {}),
        });
        return contentToReturnWithPermission;
    }

    public async getFilterSchema(args: {user: User, bundle: string, entity: string, source?: string}) {
        const {user, bundle, entity, source} = args;
        // The route may carry the bundle hid. Rights, schema and the entry cache use the name,
        // like every other content route.
        const bundleName = this._getBundleName(bundle);
        const roles = await user.getRoles();
        const viewer = viewerOf(user, roles);

        const permissionRead = PermissionService.getInstance().createPermission({
            label: `Permission to read content filter schema`,
            type: "allow",
            schema: contentTypeOf(bundleName, entity),
            actions: ["read"]
        });
        PermissionService.getInstance().checkPermission(permissionRead, roles, viewer);

        const contentSchema = ContentService.getInstance().getContentSchemaByName(bundleName, entity);
        const filterFormSchemaDefinition = FilterService.getInstance().getFilterFormSchema(contentSchema).getDefinition();

        // Runtime-schema attributes join the offer: SCOPED to one source
        // record when the caller names it (a view pinned to one product),
        // else the cached type-level aggregate. Merged before widget
        // population so attribute value inputs resolve their widgets too.
        const dynamicEntries = source
            ? await DynamicFilterSchemaService.getInstance().getScopedEntries(user, bundleName, entity, source)
            : await DynamicFilterSchemaService.getInstance().getAggregateEntries(bundleName, entity);
        DynamicFilterSchemaService.getInstance().mergeIntoFilterFormDefinition(filterFormSchemaDefinition, dynamicEntries);

        // The form offers no field the list would refuse a condition on (`unqueryablePaths`):
        // other users' roles and role permissions for a viewer who is not privileged, and
        // credentials for everyone. Entry keys use `/` for nested paths.
        const unqueryable = this._unqueryablePaths(bundleName, bundleName, entity, viewer);
        const definition = filterFormSchemaDefinition as Record<string, { items?: { fields?: ISchema } }>;
        const offered = definition.filters?.items?.fields;
        if (offered && unqueryable.length > 0) {
            const kept = _.pickBy(offered, (_entry, key) => isQueryablePath(key.split("/").join("."), unqueryable)) as ISchema;
            definition.filters = { ...definition.filters, items: { ...definition.filters.items, fields: kept } };
        }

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
        if (!inheritFrom) { return { own, inherited: {}, schema: toRuntimeSchemaDefinition(own, fieldName) }; }

        const parentHid = getHid(content?.[inheritFrom.referenceField]);
        if (!parentHid) { return { own, inherited: {}, schema: toRuntimeSchemaDefinition(own, fieldName) }; }

        let inherited: ISchemaBase = {};
        try {
            const [, parentBundle, parentEntity] = new HerpId(parentHid).getType().split("__");
            const parent = await this.getContentById({ user, bundle: parentBundle, entity: parentEntity, id: parentHid });
            const value = parent?.[inheritFrom.schemaField];
            if (value && typeof value === "object") { inherited = value as ISchemaBase; }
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
