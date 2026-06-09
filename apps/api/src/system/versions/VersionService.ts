import EventLogService from "../eventLogs/EventLogService.js";
import ContentService from "../content/ContentService.js";
import EntityService from "../entities/EntityService.js";
import FilterService from "../filters/FilterService.js";
import { consoleError } from "../utils/helper.js";
import { buildVersionValues } from "./buildVersionValues.js";
import type { IContentChangeInput } from "./buildVersionValues.js";
import { eventToContentChange } from "./eventToContentChange.js";
import VersionSnapshotService from "./VersionSnapshotService.js";
import type EventLog from "../eventLogs/EventLog.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { IVersion as IVersionBase, Hid } from "herp-types";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";

/**
 * API-side version record: references are hids (the herp-types base uses the
 * populated form). Mirrors the IContext convention.
 */
export interface IVersion extends OverrideKeys<IVersionBase, {
    createdBy: Hid<"User">;
    updatedBy: Hid<"User">;
}> {}

const VERSION_BUNDLE = "system";
const VERSION_ENTITY = "versions";

/**
 * Versions module — light history.
 *
 * Subscribes to the EventLog content-change stream (`content:create|update|
 * delete`, whose `payload.data` carries the generic before/after/actor meta)
 * and writes one `system__versions` record per change. The field-level diff
 * is computed from before/after for updates.
 *
 * Writes go through ContentService.create (no EventLog emit), so versioning
 * the versions collection cannot recurse. As a defensive guard we also skip
 * changes to the versions entity itself.
 */
class VersionService {
    private static instance: VersionService;

    /** Stable bound handler so re-subscribing replaces rather than stacks. */
    private readonly _handler = (event: EventLog) => this._onEvent(event);

    public static getInstance(): VersionService {
        if (!VersionService.instance) {
            VersionService.instance = new VersionService();
        }
        return VersionService.instance;
    }

    /**
     * Start listening for content changes. Requires the `system__versions`
     * collection to be registered (ContentService.init) beforehand.
     */
    public init() {
        EventLogService.getInstance().on(["content"], ["create", "update", "delete"], this._handler);
    }

    private _onEvent(event: EventLog) {
        try {
            const input = eventToContentChange(event);
            if (!input) return;
            // Never version the version store itself.
            if (this._isVersionContent(input.parentHid)) return;
            void this.record(input).catch((e) => consoleError("VersionService.record failed", e));
        } catch (e) {
            consoleError("VersionService._onEvent failed", e);
        }
    }

    private _isVersionContent(hid: string): boolean {
        // Version hids are minted under the versions content collection; the
        // hid type prefix encodes the entity, so a string check suffices.
        return hid.startsWith("Content__system__versions.");
    }

    /**
     * Persist a light-history version record for a content change, plus a
     * full snapshot unless the changed entity opts out (versionSnapshot:false).
     * Public so the write path can be exercised directly in tests.
     */
    public async record(input: IContentChangeInput): Promise<void> {
        const now = new Date();
        const values = buildVersionValues(input, now);
        const schema = ContentService.getInstance().getContentSchemaByName(VERSION_BUNDLE, VERSION_ENTITY);
        const content = schema.build(values);
        const created = await ContentService.getInstance().create(content);

        if (this._shouldSnapshot(input)) {
            await VersionSnapshotService.getInstance().write({
                parent: input.parentHid,
                version: created?._hid?.toString() ?? content._hid?.toString(),
                action: input.action,
                snapshot: JSON.stringify(input.after ?? {}),
                createdBy: input.actor,
                createdAt: now,
                tenant: input.tenant,
            });
        }
    }

    /**
     * A full snapshot is written when there's post-change state to capture
     * and the changed entity hasn't opted out via `versionSnapshot: false`.
     */
    private _shouldSnapshot(input: IContentChangeInput): boolean {
        if (input.after === undefined) return false;
        const [, bundle, entity] = input.parentHid.split(".")[0].split("__");
        if (!bundle || !entity) return true;
        const entityDef = EntityService.getInstance().getEntityByName(bundle, entity);
        return (entityDef?.values as { versionSnapshot?: boolean } | undefined)?.versionSnapshot !== false;
    }

    // ── Read side (permission-less; gating lives in VersionResolver) ──

    /**
     * List light-history records matching a generic filter (newest first). The
     * filter is built by the caller (resolver / aggregator) — e.g.
     * `{ parent: { $eq: hid } }` to scope to one content, or `{}` for all.
     */
    public async list(filterFields: IValues = {}): Promise<IVersion[]> {
        const schema = ContentService.getInstance().getContentSchemaByName(VERSION_BUNDLE, VERSION_ENTITY);
        const filter = FilterService.getInstance().getFilterSchema(schema).build({ _hid: "", fields: filterFields });
        const result = await ContentService.getInstance().get(VERSION_BUNDLE, VERSION_ENTITY, {
            filter,
            sort: { createdAt: -1 },
        });
        return result.data.map((c) => c.cloneValues() as IVersion);
    }

    /**
     * Reconstruct the full content state at a given version from its snapshot.
     * Without `versionHid` the most recent snapshot is returned. Returns
     * undefined when no snapshot exists (e.g. the entity opted out).
     */
    public async reconstruct(parentHid: string, versionHid?: string): Promise<IValues | undefined> {
        const snapshots = await VersionSnapshotService.getInstance().getForParent(parentHid);
        const match = versionHid
            ? snapshots.find((s) => String(s.version) === versionHid)
            : snapshots[0];
        if (!match || typeof match.snapshot !== "string") return undefined;
        try {
            return JSON.parse(match.snapshot) as IValues;
        } catch {
            return undefined;
        }
    }
}

export default VersionService;
