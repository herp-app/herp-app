import type { ITimelineEntry, ITimelinePage, ITimelineSources, IValues as IValuesEntry } from "herp-types";
import { joinType } from "herp-types";
import type { ITimeline } from "../system/timelines/Timeline.js";
import type { ISchema } from "../system/schemas/ISchema.js";
import type { IFilter } from "../system/filters/Filter.js";
import FilterService from "../system/filters/FilterService.js";
import PermissionService from "../system/permissions/PermissionService.js";
import ValidationError from "../system/schemas/ValidationError.js";
import SchemaService from "../system/schemas/SchemaService.js";
import TimelineSchema from "../system/timelines/TimelineSchema.js";
import TimelineConfigService from "../system/timelines/TimelineConfigService.js";
import TimelineService from "../system/timelines/TimelineService.js";
import type { ITimelineFetch, ITimelinePluginAccess } from "../system/timelines/TimelineService.js";
import EntityService from "../system/entities/EntityService.js";
import BundleService from "../system/bundles/BundleService.js";
import { populateSchemaWidgets } from "../system/schemas/SchemaUtils.js";
import HerpId from "../system/utils/idProvider/IdProvider.js";
import PermissionError from "../system/permissions/PermissionError.js";
import { ENTITY_STRUCTURE_ACTIONS, userHasEntityContentAccess } from "../system/permissions/entityConfigAccess.js";
import { subjectOf } from "../system/permissions/PermissionChecker.js";
import User from "../system/user/User.js";
import type Role from "../system/user/Role.js";
import { viewerOf } from "../system/permissions/guardedEntities.js";
import ContentResolver from "./ContentResolver.js";
import ConfigTypeRegistry from "../system/configTypes/ConfigTypeRegistry.js";

/**
 * @file Timeline resolver: config CRUD on timeline documents and the permission-filtered feed of a
 * record (and the count of its events), gated on the content of the timeline's target entity (config reads on read, create or
 * update, the feed on read). A designer update hands the counts and the description it clears on
 * to the service as null.
 */

const TIMELINE_SCHEMA = "Timeline";

/**
 * Resolver for timelines. Covers two concerns:
 *   - config CRUD on timeline documents, gated by the `Timeline` permission
 *     (read/create/update/delete) and persisted via migration through
 *     TimelineConfigService.
 *   - the aggregated feed for a content document, where each source is
 *     included only if the caller may read it (per-source permission, mirroring
 *     the Version / Comment / Content hierarchies).
 */
class TimelineResolver {
    private static instance: TimelineResolver;

    private constructor() {
        const permissionService = PermissionService.getInstance();
        for (const action of ["read", "create", "update", "delete"] as const) {
            permissionService.register(permissionService.createPermission({
                label: `Permission to ${action} a Timeline`,
                type: "allow",
                schema: TIMELINE_SCHEMA,
                actions: [action],
            }));
        }
    }

    public static getInstance(): TimelineResolver {
        if (!TimelineResolver.instance) {
            TimelineResolver.instance = new TimelineResolver();
        }
        return TimelineResolver.instance;
    }

    private async _checkConfig(user: User, action: "read" | "create" | "update" | "delete"): Promise<void> {
        const roles = await user.getRoles();
        const permission = PermissionService.getInstance().createPermission({
            label: `Permission to ${action} a Timeline`, type: "allow", schema: TIMELINE_SCHEMA, actions: [action],
        });
        PermissionService.getInstance().checkPermission(permission, roles);
    }

    // ── Config CRUD ────────────────────────────────────────────────────

    public async getTimelines(user: User, filter?: IFilter<ITimeline>): Promise<ITimeline[]> {
        await this._checkConfig(user, "read");
        const roles = await user.getRoles();
        const built = filter
            ? FilterService.getInstance().getFilterSchema(new TimelineSchema()).build(filter)
            : undefined;
        // Couple the config read to its target entity — a timeline config exposes
        // the entity's field structure, so only surface it to users with a content
        // right (read, create or update) on that entity, as for its forms.
        return TimelineConfigService.getInstance().getTimelines({ filter: built }).data
            .filter(t => userHasEntityContentAccess(t.values.target, roles, ENTITY_STRUCTURE_ACTIONS, subjectOf(user)))
            .map(t => t.cloneValues());
    }

    public async getTimelineById(user: User, id: string): Promise<ITimeline | undefined> {
        await this._checkConfig(user, "read");
        const timeline = TimelineConfigService.getInstance().getTimelineById(id);
        if (!timeline) {
            return undefined;
        }
        const roles = await user.getRoles();
        if (!userHasEntityContentAccess(timeline.values.target, roles, ENTITY_STRUCTURE_ACTIONS, subjectOf(user))) {
            throw new PermissionError(PermissionService.getInstance().createPermission({
                label: "Read a Timeline", type: "allow", schema: TIMELINE_SCHEMA, actions: ["read"],
            }));
        }
        return timeline.cloneValues();
    }

    public async createTimeline(timeline: ITimeline, user: User, source = "rest-api"): Promise<ITimeline> {
        await this._checkConfig(user, "create");
        const schema = SchemaService.getInstance().getSchema("timeline");
        const toCreate = schema.build({ ...timeline, type: "timeline", _hid: undefined } as ITimeline);
        const created = await TimelineConfigService.getInstance().createTimeline(toCreate.values as ITimeline, source);
        return created.cloneValues();
    }

    public async updateTimeline(id: string, timeline: Partial<ITimeline>, user: User, source = "rest-api"): Promise<ITimeline> {
        await this._checkConfig(user, "update");
        const existing = TimelineConfigService.getInstance().getTimelineById(id);
        if (!existing) { throw new Error(`Timeline ${id} not found`); }
        const schema = SchemaService.getInstance().getSchema("timeline");
        const toUpdate = schema.build({ ...existing.values, ...timeline } as ITimeline, existing.values);
        // The build drops a value the designer cleared, and the service's build would take the stored
        // one back. So a cleared count or description travels on as null, and the yml loses its key.
        // A request without a body clears nothing.
        const cleared = ConfigTypeRegistry.getInstance().clearedValues("timeline", timeline ?? {});
        const updated = await TimelineConfigService.getInstance().updateTimeline(id, { ...toUpdate.values, ...cleared } as ITimeline, source);
        return updated.cloneValues();
    }

    public async deleteTimeline(id: string, user: User, source = "rest-api"): Promise<void> {
        await this._checkConfig(user, "delete");
        await TimelineConfigService.getInstance().deleteTimeline(id, source);
    }

    /**
     * The timeline config schema (with widgets populated) so the frontend can
     * render a create/edit form. Mirrors getDisplaySchema / getFormSchema.
     */
    public async getTimelineSchema(_user: User): Promise<{ schema: ISchema }> {
        return { schema: await populateSchemaWidgets(new TimelineSchema().getDefinition()) };
    }

    // ── Aggregated feed ────────────────────────────────────────────────

    /**
     * The merged, permission-filtered feed of a specific timeline for a content
     * document. The timeline config is identified by `timelineId`; `parentHid`
     * is the content whose activity is shown. The config decides which sources
     * run; the aggregator builds the per-source filters from the parent. Sources
     * the caller cannot read are silently dropped (not an error).
     */
    public async getTimeline(args: { user: User; timelineId: string; parentHid: string; before?: string }): Promise<ITimelinePage> {
        const config = TimelineConfigService.getInstance().getTimelineById(args.timelineId);
        if (!config || !args.parentHid) { return { entries: [], hasMore: false }; }
        const fetch = await this._buildFetch(args.user, config.values.target, config.values.sources as ITimelineSources | undefined, args.parentHid);
        if (!fetch) { return { entries: [], hasMore: false }; }
        const pageSize = typeof config.values.pageSize === "number" ? config.values.pageSize : undefined;
        return TimelineService.getInstance().getTimeline(args.parentHid, { ...fetch, before: args.before, pageSize });
    }

    /**
     * The number of events of a specific timeline for a content document, without loading them
     * (a count badge). Same config lookup and per-source permission filtering as the feed: no
     * config, no parent or no readable feed counts 0. Rows hidden from the caller only by the
     * per-row projection still count (see TimelineService.countTimeline).
     */
    public async getTimelineCount(args: { user: User; timelineId: string; parentHid: string }): Promise<number> {
        const config = TimelineConfigService.getInstance().getTimelineById(args.timelineId);
        if (!config || !args.parentHid) { return 0; }
        const fetch = await this._buildFetch(args.user, config.values.target, config.values.sources as ITimelineSources | undefined, args.parentHid);
        if (!fetch) { return 0; }
        return TimelineService.getInstance().countTimeline(args.parentHid, fetch);
    }

    /**
     * Designer-only preview: builds the feed from a config passed in-flight (the
     * in-progress, unsaved form values) instead of a stored timeline, so the
     * designer reflects edits live. Capped per source to stay concise. Same
     * per-source permission filtering as the live feed.
     */
    public async previewTimeline(args: { user: User; config: ITimeline; parentHid: string; limitPerSource?: number }): Promise<ITimelineEntry[]> {
        if (!args.parentHid) { return []; }
        const sources = args.config?.sources as ITimelineSources | undefined;

        // Validate the in-flight config through the timeline schema itself —
        // consistent with create/update and automatically covers future schema
        // additions. Schema ValidationErrors already map to 400; refine a plug-in
        // source error into a clearer message before re-throwing.
        try {
            SchemaService.getInstance().getSchema("timeline").build({ ...args.config, type: "timeline" } as ITimeline);
        } catch (e) {
            if (e instanceof ValidationError && e.path[0] === "sources" && e.path[1] === "plugins") {
                throw new ValidationError({
                    path: e.path,
                    message: `Plug-in source is incomplete or invalid (${e.path.join(".")})`,
                    schemaName: TIMELINE_SCHEMA,
                    readableOnUi: true,
                });
            }
            throw e;
        }

        const fetch = await this._buildFetch(args.user, args.config?.target, sources, args.parentHid);
        if (!fetch) { return []; }
        const page = await TimelineService.getInstance().getTimeline(args.parentHid, { ...fetch, limitPerSource: args.limitPerSource ?? 2 });
        return page.entries;
    }

    /**
     * Turn a timeline's `sources` config into the permission-filtered fetch set:
     * each source is enabled only if the caller may read it (versions/comments by
     * the parent's type, plug-ins by their entity's Content permission).
     *
     * Plug-in rows are read like a content list (ContentResolver.readerFor): the
     * role's read filter and the owner scope of a guarded entity narrow the
     * query, and each row loses the fields the caller may not read (field
     * denies, other users' roles). The parent's history follows the parent as
     * the caller reads it (see ContentResolver.historyReaderFor). Undefined when
     * the caller may not read the parent (its type, the role's record filters,
     * another user's api key or device session), and when the caller may not
     * read the content of the timeline's target entity: there is no feed then.
     */
    private async _buildFetch(user: User, target: unknown, sources: ITimelineSources | undefined, parentHid: string): Promise<ITimelineFetch | undefined> {
        const roles = await user.getRoles();
        if (!userHasEntityContentAccess(target, roles, ["read"], subjectOf(user))) { return undefined; }
        const viewer = viewerOf(user, roles);
        const history = await ContentResolver.getInstance().historyReaderFor({ roles, viewer, parentHid });
        if (!history?.visible) { return undefined; }
        // Permission schemas derive from the parent content's type.
        const [, bundleName, entityName] = new HerpId(parentHid).getType().split("__");

        const can = (schema: string, action: string) =>
            PermissionService.getInstance().permission(
                PermissionService.getInstance().createPermission({ label: `${schema}:${action}`, type: "allow", schema, actions: [action] }),
                roles as Role[],
                viewer,
            ).hasAccess();

        const allowedPlugins: ITimelineFetch["plugins"] = [];
        const pluginAccess: Record<string, ITimelinePluginAccess> = {};
        for (const p of sources?.plugins ?? []) {
            const e = EntityService.getInstance().getEntityById(String(p.entity));
            if (!e) { continue; }
            const bundle = BundleService.getInstance().getBundleById(String(e.bundle));
            const reader = ContentResolver.getInstance().readerFor({ roles, viewer, bundleName: bundle.name, entity: e.name });
            if (!reader.checker.hasAccess()) { continue; }
            allowedPlugins.push(p);
            pluginAccess[String(p.entity)] = {
                scope: reader.scope(),
                project: (values) => reader.canSee(values) ? reader.project(values) as IValuesEntry : undefined,
            };
        }

        return {
            versions: Boolean(sources?.versions === true && can(joinType("Version", bundleName, entityName), "read")),
            comments: Boolean(sources?.comments === true && can(joinType("Comment", bundleName, entityName), "read")),
            plugins: allowedPlugins,
            pluginAccess,
            projectVersion: (version) => history.projectVersion(version),
        };
    }
}

export default TimelineResolver;
