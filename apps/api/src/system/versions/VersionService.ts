import EventLogService from "../eventLogs/EventLogService.js";
import ContentService from "../content/ContentService.js";
import EntityService from "../entities/EntityService.js";
import FilterService from "../filters/FilterService.js";
import { consoleError } from "../utils/helper.js";
import { buildVersionValues } from "./buildVersionValues.js";
import type { IContentChangeInput } from "./buildVersionValues.js";
import { eventToContentChange } from "./eventToContentChange.js";
import MongoAdapter from "../../adapters/MongoAdapter.js";
import VersionSnapshotService from "./VersionSnapshotService.js";
import type EventLog from "../eventLogs/EventLog.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { IFilter } from "../filters/Filter.js";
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
const VERSION_COLLECTION = "system__versions";

/**
 * Resolves the squash window (ms) for a content change — consecutive update
 * versions by the SAME actor within the window replace the previous version
 * instead of appending (one editing session = one version). Registered by
 * modules that own a policy (e.g. AssetService per AssetType); 0 = never.
 */
export type SquashWindowResolver = (parentHid: string, actor: string) => Promise<number>;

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

    private _squashResolvers: SquashWindowResolver[] = [];

    /** Register a squash-window policy (first non-zero answer wins). */
    public registerSquashWindowResolver(resolver: SquashWindowResolver) {
        this._squashResolvers.push(resolver);
    }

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
            // …nor an entity that says its changes are not history (disableVersion:true).
            if (!this._shouldVersion(input)) return;
            void this.record(input).catch((e) => consoleError("VersionService.record failed", e));
        } catch (e) {
            consoleError("VersionService._onEvent failed", e);
        }
    }

    /**
     * Whether this entity's changes are worth keeping at all.
     *
     * Some content IS the record of something that happened — a job reporting progress, a probe
     * result, a log. Versioning those writes a copy of the values on every write, one per
     * heartbeat, and nobody ever reads the history of a log line. Such an entity declares
     * `disableVersion: true`; everything else is versioned, including an entity whose definition
     * cannot be resolved right now.
     */
    private _shouldVersion(input: IContentChangeInput): boolean {
        const entityDefinition = this._entityDefinitionOf(input.parentHid);
        return (entityDefinition as { disableVersion?: boolean } | undefined)?.disableVersion !== true;
    }

    /** The entity definition behind a content hid (`Content__<bundle>__<entity>.<id>`), if known. */
    private _entityDefinitionOf(parentHid: string): IValues | undefined {
        const [, bundle, entity] = parentHid.split(".")[0].split("__");
        if (!bundle || !entity) return undefined;
        return EntityService.getInstance().getEntityByName(bundle, entity)?.values;
    }

    private _isVersionContent(hid: string): boolean {
        // Version hids are minted under the versions content collection; the
        // hid type prefix encodes the entity, so a string check suffices.
        return hid.startsWith("Content__system__versions.");
    }

    /**
     * Persist a light-history version record for a content change, plus a
     * full snapshot unless the changed entity opts out (disableVersionSnapshot:true).
     * Public so the write path can be exercised directly in tests.
     */
    public async record(input: IContentChangeInput): Promise<void> {
        const now = new Date();

        // Autosave squashing: within the policy window, an update by the same
        // actor REPLACES the previous update-version instead of appending.
        if (input.action === "update") {
            try {
                await this._squashPreviousVersion(input, now);
            } catch (e) {
                consoleError("VersionService: squash check failed", e);
            }
        }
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

    private async _squashPreviousVersion(input: IContentChangeInput, now: Date): Promise<void> {
        let windowMs = 0;
        for (const resolver of this._squashResolvers) {
            windowMs = await resolver(input.parentHid, input.actor);
            if (windowMs > 0) break;
        }
        if (windowMs <= 0) return;

        const [latest] = await this.list({ parent: { $eq: input.parentHid } });
        if (!latest) return;
        const createdAt = latest.createdAt ? new Date(String(latest.createdAt)).getTime() : 0;
        if (
            latest.action !== "update"
            || String(latest.createdBy ?? "") !== input.actor
            || now.getTime() - createdAt >= windowMs
        ) {
            return;
        }
        await this._deleteVersions([String(latest._hid)]);
    }

    /** Hard-delete version records + their snapshots. */
    private async _deleteVersions(versionHids: string[]): Promise<void> {
        for (const hid of versionHids) {
            const objectId = hid.split(".").pop() ?? "";
            await MongoAdapter.getInstance().deleteDocumentHardById(VERSION_COLLECTION, objectId);
        }
        await VersionSnapshotService.getInstance().deleteForVersions(versionHids);
    }

    /**
     * Retention pruning for one content document: keep the newest `keep`
     * versions (and drop everything older than `maxAgeMs` when set); with
     * `all` every version goes. Returns the number of removed versions.
     * Blobs referenced only by pruned versions become sweepable for the GC.
     */
    public async pruneForParent(args: { parent: string; keep?: number; maxAgeMs?: number; all?: boolean }): Promise<number> {
        const versions = await this.list({ parent: { $eq: args.parent } });
        const now = Date.now();
        const prunable = versions.filter((version, index) => {
            if (args.all) return true;
            if (args.keep !== undefined && index >= args.keep) return true;
            if (args.maxAgeMs !== undefined) {
                const createdAt = version.createdAt ? new Date(String(version.createdAt)).getTime() : 0;
                if (now - createdAt > args.maxAgeMs) return true;
            }
            return false;
        });
        if (prunable.length > 0) {
            await this._deleteVersions(prunable.map((version) => String(version._hid)));
        }
        return prunable.length;
    }

    /**
     * A full snapshot is written when there's post-change state to capture
     * and the changed entity hasn't opted out via `disableVersionSnapshot: true`.
     */
    private _shouldSnapshot(input: IContentChangeInput): boolean {
        if (input.after === undefined) return false;
        const entityDefinition = this._entityDefinitionOf(input.parentHid);
        return (entityDefinition as { disableVersionSnapshot?: boolean } | undefined)?.disableVersionSnapshot !== true;
    }

    // ── Read side (permission-less; gating lives in VersionResolver) ──

    /**
     * List light-history records matching a generic filter (newest first). The
     * filter is built by the caller (resolver / aggregator) — e.g.
     * `{ parent: { $eq: hid } }` to scope to one content, or `{}` for all.
     */
    public async list(filterFields: IFilter["fields"] = {}): Promise<IVersion[]> {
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
