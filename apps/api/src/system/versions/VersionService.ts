import EventLogService from "../eventLogs/EventLogService.js";
import ContentService from "../content/ContentService.js";
import EntityService from "../entities/EntityService.js";
import FilterService from "../filters/FilterService.js";
import { consoleError, hidIdPart } from "../utils/helper.js";
import { buildVersionValues } from "./buildVersionValues.js";
import type { IContentChangeInput } from "./buildVersionValues.js";
import { eventToContentChange } from "./eventToContentChange.js";
import MongoAdapter from "../../adapters/MongoAdapter.js";
import VersionSnapshotService from "./VersionSnapshotService.js";
import { mergeFieldChanges } from "./mergeFieldChanges.js";
import { getVersionsConfig } from "../../serverconfig/index.js";
import type EventLog from "../eventLogs/EventLog.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { IFilter } from "../filters/Filter.js";
import type { IFieldChange, IVersion as IVersionBase, Hid } from "herp-types";
import { contentTypeOf, hidHex, isHidOfType, parseContentHid } from "herp-types";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";

/**
 * @file Light history of content: records a version (and, unless opted out, a snapshot) for each
 * content change, squashes consecutive edits of one actor, lists, prunes and reconstructs versions.
 */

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
 * modules that own a policy for some content (e.g. AssetService per
 * AssetType). `undefined` means "not mine" — the next resolver is asked and
 * finally the entity's `versionSquashWindowMinutes` / the system default
 * applies; a number (including 0 = never) is a claim that ends the lookup.
 */
export type SquashWindowResolver = (parentHid: string, actor: string | undefined) => Promise<number | undefined>;

/** Entity-level version settings VersionService reads (typed subset of IEntity). */
interface IEntityVersionSettings {
    disableVersion?: boolean;
    disableVersionSnapshot?: boolean;
    versionSquashWindowMinutes?: number;
}

/** The stored `changes` JSON of a version as IFieldChange[]; anything unreadable counts as no diff. */
function parseChanges(changes: unknown): IFieldChange[] {
    if (typeof changes !== "string" || changes === "") { return []; }
    try {
        const parsed: unknown = JSON.parse(changes);
        return Array.isArray(parsed) ? (parsed as IFieldChange[]) : [];
    } catch {
        return [];
    }
}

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

    /**
     * Pending write per parent hid. Two saves of the same record arriving
     * within milliseconds must not both read the same "latest" version — the
     * second would then append instead of squashing — so writes for one
     * parent run strictly one after the other; different parents stay
     * independent.
     */
    private readonly _recordChains = new Map<string, Promise<void>>();

    /** Register a squash-window policy (the first resolver that claims the parent wins). */
    public registerSquashWindowResolver(resolver: SquashWindowResolver) {
        this._squashResolvers.push(resolver);
    }

    /** Remove a previously registered squash-window policy. */
    public unregisterSquashWindowResolver(resolver: SquashWindowResolver) {
        this._squashResolvers = this._squashResolvers.filter((registered) => registered !== resolver);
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
            if (!input) { return; }
            // Never version the version store itself.
            if (this._isVersionContent(input.parentHid)) { return; }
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
        return this._entityDefinitionOf(input.parentHid)?.disableVersion !== true;
    }

    /** The entity definition behind a content hid (`Content__<bundle>__<entity>.<id>`), if known. */
    private _entityDefinitionOf(parentHid: string): IEntityVersionSettings | undefined {
        const ref = parseContentHid(parentHid);
        if (!ref?.bundle || !ref.entity) { return undefined; }
        return EntityService.getInstance().getEntityByName(ref.bundle, ref.entity)?.values as IEntityVersionSettings | undefined;
    }

    private _isVersionContent(hid: string): boolean {
        // A version hid has the content type of the versions entity. The type of a hid names its
        // entity, so checking the type is enough.
        return isHidOfType(hid, contentTypeOf(VERSION_BUNDLE, VERSION_ENTITY));
    }

    /**
     * Persist a light-history version record for a content change, plus a
     * full snapshot unless the changed entity opts out (disableVersionSnapshot:true).
     * Nothing is written for an entity that opted out of history altogether
     * (disableVersion:true). Writes for the same parent are serialised (see
     * `_recordChains`); the returned promise settles with this write.
     * Public so the write path can be exercised directly in tests.
     */
    public record(input: IContentChangeInput): Promise<void> {
        if (!this._shouldVersion(input)) { return Promise.resolve(); }

        const previous = this._recordChains.get(input.parentHid) ?? Promise.resolve();
        const run = previous.then(() => this._record(input));
        // The chain link never rejects, so one failed write does not poison the
        // writes queued behind it; the caller still sees the failure via `run`.
        const link = run.then(() => undefined, () => undefined);
        this._recordChains.set(input.parentHid, link);
        void link.then(() => {
            if (this._recordChains.get(input.parentHid) === link) { this._recordChains.delete(input.parentHid); }
        });
        return run;
    }

    private async _record(input: IContentChangeInput): Promise<void> {
        const now = new Date();

        // Autosave squashing: within the policy window, an update by the same
        // actor REPLACES the previous update-version instead of appending. The
        // squashed version's diff is folded into this one so the survivor
        // describes the whole edit, not just the last delta.
        let squashedChanges: IFieldChange[] | undefined;
        if (input.action === "update") {
            try {
                squashedChanges = await this._squashPreviousVersion(input, now);
            } catch (e) {
                consoleError("VersionService: squash check failed", e);
            }
        }
        const values = buildVersionValues(input, now);
        if (squashedChanges) {
            values.changes = JSON.stringify(mergeFieldChanges(squashedChanges, parseChanges(values.changes)));
        }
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
     * Squash window (ms) for a content change: the first registered resolver
     * that claims the parent decides; otherwise the entity's
     * `versionSquashWindowMinutes`, and without one the system default
     * (`app.versions.squashWindowMinutes`). Minutes throughout, like the
     * AssetType policy.
     */
    private async _squashWindowMs(input: IContentChangeInput): Promise<number> {
        for (const resolver of this._squashResolvers) {
            const claimed = await resolver(input.parentHid, input.actor);
            if (claimed !== undefined) { return Math.max(0, claimed); }
        }
        const entityMinutes = this._entityDefinitionOf(input.parentHid)?.versionSquashWindowMinutes;
        const minutes = typeof entityMinutes === "number" && Number.isFinite(entityMinutes) && entityMinutes >= 0
            ? entityMinutes
            : getVersionsConfig().squashWindowMinutes;
        return minutes * 60 * 1000;
    }

    /**
     * Hard-delete the newest previous version when it is an update by the
     * same actor inside the squash window. Returns the removed version's diff
     * so the caller can fold it into the replacing version; undefined when
     * nothing was squashed. An anonymous change (no actor) never squashes.
     */
    private async _squashPreviousVersion(input: IContentChangeInput, now: Date): Promise<IFieldChange[] | undefined> {
        const actorId = hidIdPart(input.actor);
        if (!actorId) { return undefined; }
        const windowMs = await this._squashWindowMs(input);
        if (windowMs <= 0) { return undefined; }

        const [latest] = await this.list({ parent: { $eq: input.parentHid } });
        if (!latest) { return undefined; }
        const createdAt = latest.createdAt ? new Date(String(latest.createdAt)).getTime() : 0;
        if (
            latest.action !== "update"
            || hidIdPart(latest.createdBy) !== actorId
            || now.getTime() - createdAt >= windowMs
        ) {
            return undefined;
        }
        await this._deleteVersions([String(latest._hid)]);
        return parseChanges(latest.changes);
    }

    /** Hard-delete version records + their snapshots. */
    private async _deleteVersions(versionHids: string[]): Promise<void> {
        for (const hid of versionHids) {
            const objectId = hidHex(hid);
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
            if (args.all) { return true; }
            if (args.keep !== undefined && index >= args.keep) { return true; }
            if (args.maxAgeMs !== undefined) {
                const createdAt = version.createdAt ? new Date(String(version.createdAt)).getTime() : 0;
                if (now - createdAt > args.maxAgeMs) { return true; }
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
        if (input.after === undefined) { return false; }
        return this._entityDefinitionOf(input.parentHid)?.disableVersionSnapshot !== true;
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
     * The number of light-history records matching a generic filter (see {@link list}), without
     * loading them.
     */
    public async count(filterFields: IFilter["fields"] = {}): Promise<number> {
        const schema = ContentService.getInstance().getContentSchemaByName(VERSION_BUNDLE, VERSION_ENTITY);
        const filter = FilterService.getInstance().getFilterSchema(schema).build({ _hid: "", fields: filterFields });
        const result = await ContentService.getInstance().getHids(VERSION_BUNDLE, VERSION_ENTITY, { limit: 1, filter });
        return result.length;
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
        if (!match || typeof match.snapshot !== "string") { return undefined; }
        try {
            return JSON.parse(match.snapshot) as IValues;
        } catch {
            return undefined;
        }
    }
}

export default VersionService;
