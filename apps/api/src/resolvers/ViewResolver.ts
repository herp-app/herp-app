import type { IView } from "../system/views/View.js";
import LabelService from "../system/labels/LabelService.js";
import type { IEntity } from "../system/entities/Entity.js";
import type { ISchema } from "../system/schemas/ISchema.js";
import type { IValues } from "../system/fields/BaseCollection.js";
import type { IContent } from "../system/content/Content.js";
import type { IFieldNumber } from "../system/fields/fields/FieldNumber.js";
import type { IFilter } from "../system/filters/Filter.js";
import type { IListResponse, IListSort } from "../system/utils/query/IQuery.js";
import View from "../system/views/View.js";
import ViewService from "../system/views/ViewService.js";
import PermissionService from "../system/permissions/PermissionService.js";
import User from "../system/user/User.js";
import _ from 'lodash';
import { populateByLevel, populateSchemaWidgets } from "../system/schemas/SchemaUtils.js";
import { MENU_POPULATE_EXCLUSIONS } from "../system/menu/menuPopulateExclusions.js";
import ViewSchema from "../system/views/ViewSchema.js";
import FilterService from "../system/filters/FilterService.js";
import DynamicFilterSchemaService from "../system/filters/DynamicFilterSchemaService.js";
import { consoleLog, isOfType } from "../system/utils/helper.js";
import ContentService from "../system/content/ContentService.js";
import Resolver from "../system/resolver/Resolver.js";
import HerpId from "../system/utils/idProvider/IdProvider.js";
import CounterService from "../system/counters/CounterService.js";
import { parse } from "herp-expressions";
import { contentTypeOf } from "herp-types";
import SchemaService from "../system/schemas/SchemaService.js";
import { emitContentEvent } from "../system/eventLogs/emitContentEvent.js";
import ValidationError from "../system/schemas/ValidationError.js";
import { isPrivileged, ruleFor, viewerOf } from "../system/permissions/guardedEntities.js";
import PermissionError from "../system/permissions/PermissionError.js";
import { userHasEntityContentAccess } from "../system/permissions/entityConfigAccess.js";
import { subjectOf } from "../system/permissions/PermissionChecker.js";
import { mapWithConcurrency } from "../system/utils/concurrency.js";
import ContentResolver from "./ContentResolver.js";

/**
 * @file Views: reading and writing view configurations with their permissions, and the kanban
 * card move (column change plus weight reordering, drawing parking weights from the counter).
 * What a user reads, its `_label` included, goes through the user's read mask. Each write of a
 * move generates a missing serial from what the mover reads (ContentResolver.recordReaderFor), or
 * leaves it missing when that read withholds what it needs, so no write of the move fails for it.
 * A row or header action keeps its workflow arm's target as a bare hid (MENU_POPULATE_EXCLUSIONS).
 * The entity merged under `entity` is populated one level below the answer's top (depthOffset 1),
 * so none of its records sits deeper than MAX_VALUE_DEPTH in the answer. The dynamic filter entries
 * of a view read are cached under the bundle name, never under the hid the entity carries.
 */


const permissionRead = PermissionService.getInstance().createPermission({
    label: "Read a View",
    type: "allow",
    schema: `View`,
    actions: ["read"]
});

const permissionUpdate = PermissionService.getInstance().createPermission({
    label: "Update a View",
    type: "allow",
    schema: `View`,
    actions: ["update"],
});

const permissionCreate = PermissionService.getInstance().createPermission({
    label: "Create a View",
    type: "allow",
    schema: `View`,
    actions: ["create"],
});


/**
 * Service singleton to work with views
 *
 * @class ViewService
 */
class ViewResolver {
    private static instance: ViewResolver;
    
    /**
     * Creates an instance of ViewService.
     * @memberof ViewService
     */
    private constructor() {
        const permissionService = PermissionService.getInstance();
        permissionService.register(permissionCreate);
        permissionService.register(permissionUpdate);
        permissionService.register(permissionRead);
    }

    public static getInstance(): ViewResolver {
        if (!ViewResolver.instance) {
            ViewResolver.instance = new ViewResolver();
        }

        return ViewResolver.instance;
    }


    private async _populate (props: {data: View}): Promise<IView> {
        const {data} = props;
        // Populate view only by level 3 to prevent heavy data load
        const output = await populateByLevel({
            maxLevel: 3,
            data: data,
            exclude: [["bundle"]],
            excludeByType: MENU_POPULATE_EXCLUSIONS,
        });

        // Entity needs to be fully populated
        const entity = await Resolver.resolve("Entity", data.entity);
        // Merged under `entity`, one level below the answer's top.
        const completePopulatedEntity = await populateByLevel({data: entity, exclude: [["bundle"]], excludeByType: MENU_POPULATE_EXCLUSIONS, depthOffset: 1});

        // Populate per-column display-widget overrides. The column
        // `widget` is a FieldWidget reference nested deep in the table
        // structure; the maxLevel:3 walk above may not reach it, so
        // resolve any still-string hids explicitly here. Already-
        // populated objects (resolved by the walk) are left as-is.
        const columns = (output as { viewType?: { table?: { columns?: Array<{ widget?: unknown }> } } })
            .viewType?.table?.columns;
        if (columns) {
            for (const column of columns) {
                if (column.widget && typeof column.widget === "string") {
                    try {
                        const widget = await Resolver.resolve("FieldWidget", column.widget);
                        column.widget = widget.cloneValues();
                    } catch (e) {
                        // Unresolvable widget hid — drop the override so the
                        // runtime falls back to the field's default widget
                        // instead of choking on a bare hid string.
                        consoleLog("ViewResolver._populate: column widget could not be resolved", column.widget, e);
                        delete column.widget;
                    }
                }
            }
        }

        //  merge both populations together
        return {
            ...output,
            entity: completePopulatedEntity,
        } as IView;
    }

    /**
     * Returns all Views for api endpoints
     * This considers the Permission and later filter selection.
     *
     * @param {User} user
     * @return {*}  {Promise<Array<View>>}
     * @memberof ViewResolver
     */
    public async getViews(args: {
        user: User;
        filter?: IFilter<IView>, 
        limit?: number; 
        skip?: number; 
        sort?: IListSort;
    }): Promise<IListResponse<Partial<IView>>> {
        const { user, limit, skip, sort } = args;
        const roles = await user.getRoles();
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const schema = SchemaService.getInstance().getSchema("view");
        const permissionFilterAddition: IFilter = permissionReadChecker.getFilter();
        const filterMask: IFilter = {
            _hid: "",
            fields: {
                deleted: {$ne: true},
                ...args.filter?.fields ? args.filter.fields : {},
                ...permissionFilterAddition.fields,
            }
        };
        const filterSchema = FilterService.getInstance().getFilterSchema(schema);
        const filter = filterSchema.build(filterMask);

        const views = ViewService.getInstance().getViews({skip, limit, sort, filter});

        // Skip views whose entity the user has no read right on; populate the
        // rest side by side — each one walks its own reference graph.
        const readable = views.data.filter((item) => !item.entity || userHasEntityContentAccess(item.entity, roles, ["read"], subjectOf(user)));
        const data: IView[] = await mapWithConcurrency(readable, 5, (item) => this._populate({data: item}));
        return {
            data: await LabelService.getInstance().attachAll(permissionReadChecker.applyPermissionOnContents(data), readable, (values) => permissionReadChecker.applyPermissionOnContent(values)),
            length: data.length,
        };
    }


    /**
     * Returns a specific View by id for api endpoints
     * This considers the Permission and later filter selection.
     *
     * @param {User} user
     * @return {*}  {Promise<View>}
     * @memberof ViewResolver
     */
    public async getViewById(id: string, user: User): Promise<Partial<IView>> {
        const roles = await user.getRoles();

        // check general read permission
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const view = ViewService.getInstance().getViewById(id);

        if (view) {
            // Reading a view's fields requires read on its entity's content.
            if (view.entity && !userHasEntityContentAccess(view.entity, roles, ["read"], subjectOf(user))) {
                throw new PermissionError(permissionRead);
            }

            let populatedView = await this._populate({data: view});

            if (!populatedView.entity) {
                return undefined;
            }
            
            // Populate the entity filter schema. A freshly-created entity
            // may not yet have a registered content schema (content collection
            // not provisioned), in which case `getContentSchemaByName` throws.
            // Treat that as "no filter yet" and let the view load anyway —
            // the designer needs to be reachable so the user can configure
            // the new view.
            if (isOfType<IEntity>(populatedView.entity, "fields")) {
                try {
                    const contentSchema = ContentService.getInstance().getContentSchemaByName(populatedView.entity.bundle, populatedView.entity.name);
                    const filterSchemaStructure = FilterService.getInstance().getFilterFormSchema(contentSchema).getDefinition();
                    // Runtime-schema attributes join the view's filter offer as
                    // the cached type-level aggregate; a view pinned to one
                    // source record swaps in the scoped set client-side.
                    // The entity names its bundle by hid. The aggregate cache
                    // is keyed by the bundle name, which the content schema carries.
                    DynamicFilterSchemaService.getInstance().mergeIntoFilterFormDefinition(
                        filterSchemaStructure,
                        await DynamicFilterSchemaService.getInstance().getAggregateEntries(contentSchema.bundle, populatedView.entity.name),
                    );
                    populatedView.filterSchema = await populateSchemaWidgets(filterSchemaStructure);
                } catch (e) {
                    // Missing content schema — skip filterSchema population
                    // (the designer must still load so the user can finish
                    // configuring the view). Log so operational silence
                    // doesn't hide a deeper FilterService / Schema issue.
                    consoleLog("ViewResolver._populate: filterSchema population skipped for view", populatedView._hid?.toString(), e);
                }
            }

            return LabelService.getInstance().attach(permissionReadChecker.applyPermissionOnContent(populatedView), view, (values) => permissionReadChecker.applyPermissionOnContent(values));
        }

        return undefined;
    }


    /**
     * Creates a View with user context
     *
     * @param {IView} view
     * @param {User} user
     * @return {*}  {Promise<View>}
     * @memberof ViewResolver
     */
    public async createView(view: IView, user: User, source: string = 'system'): Promise<Partial<IView>> {
        const roles = await user.getRoles();

        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionCreate, roles, view);


        // get schema with permissions
        const schema = SchemaService.getInstance().getSchema("view");
        const viewToCreate = schema.build({
            ...permissionChecker.applyPermissionOnContent(view) as IView,
            type: "view",
            _hid: undefined,
        });
        const viewCreated = await ViewService.getInstance().createView(viewToCreate.values as IView, source);
        const populated = await this._populate({data: viewCreated});
        return  PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(populated);
    }

    /**
     * Update a View with user context
     *
     * @param {IView} view
     * @param {User} user
     * @return {*}  {Promise<View>}
     * @memberof ViewResolver
     */
    public async updateView(id: string, view: Partial<IView>, user: User, source: string = 'system'): Promise<Partial<IView>> {
        const roles = await user.getRoles();
        const permissionChecker = PermissionService.getInstance().checkPermissionStrict(permissionUpdate, roles, view);
        const toUpdateWithPermission = permissionChecker.applyPermissionOnContent(view);

        // One build only, in the service, against the stored view: a second build over an already
        // complete dataset would resurrect keys the update cleared with `null` (see FormResolver).
        const viewUpdated = await ViewService.getInstance().updateView(id, toUpdateWithPermission as IView, source);

        const populated = await this._populate({data: viewUpdated});
        return  PermissionService.getInstance().permission(permissionRead, roles).applyPermissionOnContent(populated);
    }

    /**
     * Update a kanban card of a View - special endpoint to make kanban card movement more performant
     *
     * @param {IView} update
     * @param {User} user
     * @return {*}  {Promise<View>}
     * @memberof ViewResolver
     */
    public async updateViewKanbanCard(id: string, update: {_hid: HerpId, toIndex?: number, toColumn: string, place?: string}, user: User, tenant?: string): Promise<IContent> {
        const roles = await user.getRoles();
        const subject = subjectOf(user);

        const loadedView = await ViewService.getInstance().getViewById(id);
        if (!loadedView.viewType.kanban) {
            throw new Error("View is not a kanban view");
        }

        const entityOfView = await Resolver.resolve("Entity", loadedView.entity);
        const bundleOfEntity = await Resolver.resolve("Bundle", entityOfView.bundle);

        const kanbanSettings = loadedView.viewType.kanban;
        const columnKey = Object.entries(entityOfView.fields).find(([, fieldReference]) => String(fieldReference) === String(kanbanSettings.columns))[0];
        const indexKey = Object.entries(entityOfView.fields).find(([, fieldReference]) => String(fieldReference) === String(kanbanSettings.weight))[0];
        
        const hasColumnPermission = PermissionService.getInstance().permission(
            PermissionService.getInstance().createPermission({actions: ["update"], fields: [columnKey], schema: contentTypeOf(bundleOfEntity.name, entityOfView.name), type: "allow", label: "Update Column"}), 
            roles,
            subject,
        ).hasAccess();

        const hasIndexPermission = PermissionService.getInstance().permission(
            PermissionService.getInstance().createPermission({actions: ["update"], fields: [indexKey], schema: contentTypeOf(bundleOfEntity.name, entityOfView.name), type: "allow", label: "Update Index"}), 
            roles,
            subject,
        ).hasAccess();

        // The card must be a record of the view's entity: the move writes it through that
        // entity's schema and answers with it, so a foreign hid (a user, an api key) is refused
        // before anything is loaded or written.
        const contentSchemaName = contentTypeOf(bundleOfEntity.name, entityOfView.name);
        const cardHid = String(update?._hid ?? "");
        if (!cardHid.startsWith(`${contentSchemaName}.`)) {
            throw new ValidationError({
                path: ["_hid"],
                message: `The card ${cardHid} is not an entry of ${bundleOfEntity.name}/${entityOfView.name}`,
                errorText: "This card does not belong to the view",
            });
        }

        const contentToUpdate = await ContentService.getInstance().getByHerpId(update._hid);

        // Moving a card is an update of that record: the same strict check (the role's record
        // filters and own grants included) a form save passes. The field checks above only decide
        // which of the two fields the move may set. Users, roles, keys, sessions and tenants are
        // administration.
        const permissionUpdateContent = PermissionService.getInstance().createPermission({actions: ["update"], schema: contentSchemaName, type: "allow", label: `Update the entries of ${bundleOfEntity.name}/${entityOfView.name}`});
        PermissionService.getInstance().checkPermissionStrict(permissionUpdateContent, roles, contentToUpdate, subject);
        const viewer = viewerOf(user, roles);
        const guardRule = ruleFor(bundleOfEntity.name, entityOfView.name);
        if (guardRule && !isPrivileged(guardRule, viewer)) {
            throw new PermissionError(permissionUpdateContent);
        }

        const initialContent = contentToUpdate.cloneValues();
        const contentSchema = ContentService.getInstance().getContentSchemaByName(bundleOfEntity.name, entityOfView.name);
        // Every write of the move runs the service's own preparation pass, which generates what a
        // record still misses (a serial stored before its field existed). It reads as the mover
        // reads (see ContentResolver.recordReaderFor), as a form save of theirs would: what that read
        // withholds leaves the serial missing instead of failing the write.
        const writeAsMover = { readRecord: ContentResolver.getInstance().recordReaderFor({ roles, viewer }) };


        // Update the dropped card
        let updateObject: IValues = {};
        
        if (hasColumnPermission) {
            if (initialContent[columnKey] !== update.toColumn) {
                updateObject[columnKey] = update.toColumn;
            }
        }

        // Need to set a parking index to move indexes without getting in conflict with unique index field
        const parkingIndex = 999999999999999;
        // Check if parking index is free
        const contentWithParkingIndex = await ContentService.getInstance().get(bundleOfEntity.name, entityOfView.name, {
            filter: FilterService.getInstance().getFilterSchema(contentSchema).build({fields: {
                [indexKey]: {$gt: parkingIndex - 1000},
            }}),
        });
        if (contentWithParkingIndex.length > 0) {
            for (const toUpdate of contentWithParkingIndex.data) {
                const weightField = (await Resolver.resolve("BaseCollection", (entityOfView.fields as Record<string, string>)[indexKey])).cloneValues();
                if (isOfType<IFieldNumber>(weightField, "fieldType", "number") && typeof weightField.defaultValue === "string") {
                    const expressions = parse(weightField.defaultValue);
                    const indexExpr = expressions.find(e => e.type === 'index');
                    if (!indexExpr || indexExpr.type !== 'index') { continue; }
                    const newIndex = await CounterService.getInstance().next(indexExpr.indexName);
                    const updateParkingContent = contentSchema.build({[indexKey]: newIndex.value}, toUpdate.cloneValues());
                    await ContentService.getInstance().update(updateParkingContent._hid.toString(), updateParkingContent, writeAsMover);
                }
                // here could be implemented an alternative approach to reset the parking index when index resolution is not working.
            }
        }

        const updateContentToParking = contentSchema.build({...updateObject, [indexKey]: parkingIndex}, initialContent);
        await ContentService.getInstance().update(update._hid.toString(), updateContentToParking, writeAsMover);

        if (hasIndexPermission) {
            // Move all cards up or down
            const rawOldIndex = Number(initialContent[indexKey]);
            // Pre-existing rows (created before this kanban view added
            // the weight field) have no value here, so `Number(...)` is
            // NaN. The filter schema rejects NaN for a `$gte`/`$lte` on
            // a number field, which blew up the whole drag. Fall back
            // to `update.toIndex` — the card slots into the requested
            // position without shifting others; the user can re-sort
            // later. Subsequent saves go through the normal path
            // because the move itself writes a numeric weight.
            const oldIndex = Number.isFinite(rawOldIndex) ? rawOldIndex : (update.toIndex ?? 0);
            const direction = oldIndex > update.toIndex ? 1 : -1;
            const indexToSet = direction > 0 && update.place === "below" ? update.toIndex + 1
                : direction < 0 && update.place === "above" ? update.toIndex - 1
                    : update.toIndex ? update.toIndex
                        : oldIndex;
            const upperIndex = Math.max(indexToSet, oldIndex);
            const lowerIndex = Math.min(indexToSet, oldIndex);

            if (initialContent[indexKey] !== indexToSet) {
                updateObject[indexKey] = indexToSet;
            }

            const filter = FilterService.getInstance().getFilterSchema(contentSchema).build({fields: {
                [indexKey]: { $gte: lowerIndex, $lte: upperIndex},
            }});

            const contentBetween = await ContentService.getInstance().get(bundleOfEntity.name, entityOfView.name, {
                filter,
                sort: {
                    [indexKey]: direction === 1 ? -1 : 1,
                }
            });
    
            for (const content of contentBetween.data) {
                const contentRaw = content.cloneValues();
                const cardBetweenToChange = contentSchema.build({
                    [indexKey]: Number(contentRaw[indexKey]) + direction,
                }, contentRaw);
                await ContentService.getInstance().update(contentRaw._hid.toString(), cardBetweenToChange, writeAsMover);
            }
        }

        // Set index back from parking index to the correct index
        const updateContent = contentSchema.build(updateObject, initialContent);
        const contentToReturn = await ContentService.getInstance().update(update._hid.toString(), updateContent, writeAsMover);

        // Record a version only when the move actually changed the column. The
        // weight is an internal ordering index — a pure reorder is noise, so a
        // weight-only move produces no version, and the weight delta of a
        // cross-column move is excluded from the diff (by aligning it on
        // `before`) so the timeline shows only the meaningful column change.
        // `after` stays the full persisted state for an accurate snapshot.
        //
        // Through the content bus helper, like every other write: the bundle segment is the
        // bundle's name, so content-event workflows, the search indexer and the user cache see the
        // move like any update.
        const columnChanged = hasColumnPermission && updateObject[columnKey] !== undefined;
        if (columnChanged) {
            const after = contentToReturn.cloneValues();
            const before = {...initialContent, [indexKey]: after[indexKey]};
            emitContentEvent({
                action: "update",
                bundle: bundleOfEntity.name,
                entity: entityOfView.name,
                hid: updateContent._hid.toString(),
                before,
                after,
                actor: user._hid.toString(),
                tenant,
            });
        }

        // The answer is a read of the moved record, as on the content API (see
        // ContentResolver.readerFor): the caller's read mask, credentials included, and the
        // guarded-entity projection apply.
        const reader = ContentResolver.getInstance().readerFor({ roles, viewer, bundleName: bundleOfEntity.name, entity: entityOfView.name });
        return reader.project(contentToReturn.cloneValues()) as IContent;
    }

    /**
     * Returns the View schema (with widgets populated) so the create form can render its fields.
     * Mirrors `DisplayResolver.getDisplaySchema`.
     */
    public async getViewSchema(_user: User): Promise<{schema: ISchema}> {
        const schema = new ViewSchema();
        return {
            schema: await populateSchemaWidgets(schema.getDefinition()),
        };
    }

}

export default ViewResolver;
