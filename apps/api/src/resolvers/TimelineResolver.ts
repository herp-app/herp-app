import type { ITimelineEntry, ITimelineSources } from "herp-types";
import type { ITimeline } from "../system/timelines/Timeline.js";
import type { ISchema } from "../system/schemas/ISchema.js";
import PermissionService from "../system/permissions/PermissionService.js";
import SchemaService from "../system/schemas/SchemaService.js";
import TimelineSchema from "../system/timelines/TimelineSchema.js";
import TimelineConfigService from "../system/timelines/TimelineConfigService.js";
import TimelineService from "../system/timelines/TimelineService.js";
import EntityService from "../system/entities/EntityService.js";
import BundleService from "../system/bundles/BundleService.js";
import { populateSchemaWidgets } from "../system/schemas/SchemaUtils.js";
import HerpId from "../system/utils/idProvider/IdProvider.js";
import User from "../system/user/User.js";
import type Role from "../system/user/Role.js";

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

    public async getTimelines(user: User): Promise<ITimeline[]> {
        await this._checkConfig(user, "read");
        return TimelineConfigService.getInstance().getTimelines().data.map(t => t.cloneValues());
    }

    public async getTimelineById(user: User, id: string): Promise<ITimeline | undefined> {
        await this._checkConfig(user, "read");
        return TimelineConfigService.getInstance().getTimelineById(id)?.cloneValues();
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
        if (!existing) throw new Error(`Timeline ${id} not found`);
        const schema = SchemaService.getInstance().getSchema("timeline");
        const toUpdate = schema.build({ ...existing.values, ...timeline } as ITimeline, existing.values);
        const updated = await TimelineConfigService.getInstance().updateTimeline(id, toUpdate.values as ITimeline, source);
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
    public async getTimeline(args: { user: User; timelineId: string; parentHid: string }): Promise<ITimelineEntry[]> {
        const config = TimelineConfigService.getInstance().getTimelineById(args.timelineId);
        const parentHid = args.parentHid;
        if (!config || !parentHid) return [];

        const roles = await args.user.getRoles();
        // Permission schemas derive from the parent content's type.
        const [, bundleName, entityName] = new HerpId(parentHid).getType().split("__");
        const sources = config.values.sources as ITimelineSources | undefined;

        const can = (schema: string, action: string) =>
            PermissionService.getInstance().permission(
                PermissionService.getInstance().createPermission({ label: `${schema}:${action}`, type: "allow", schema, actions: [action] }),
                roles as Role[],
            ).hasAccess();

        const allowedPlugins = (sources?.plugins ?? []).filter((p) => {
            const e = EntityService.getInstance().getEntityById(String(p.entity));
            if (!e) return false;
            const bundle = BundleService.getInstance().getBundleById(String(e.bundle));
            return can(`Content__${bundle.name}__${e.name}`, "read");
        });

        return TimelineService.getInstance().getTimeline(parentHid, {
            versions: Boolean(sources?.versions === true && can(`Version__${bundleName}__${entityName}`, "read")),
            comments: Boolean(sources?.comments === true && can(`Comment__${bundleName}__${entityName}`, "read")),
            plugins: allowedPlugins,
        });
    }
}

export default TimelineResolver;
