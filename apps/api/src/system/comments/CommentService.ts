import ContentService from "../content/ContentService.js";
import EventLogService from "../eventLogs/EventLogService.js";
import { emitContentEvent } from "../eventLogs/emitContentEvent.js";
import FilterService from "../filters/FilterService.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { IFilter } from "../filters/Filter.js";
import type { IComment as ICommentBase, Hid } from "herp-types";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";

/**
 * @file Comment persistence (permission-less): create, list, count, read, update and delete the
 * comments of content documents, with the content-change events and the timeline refresh signal.
 */

const COMMENT_BUNDLE = "system";
const COMMENT_ENTITY = "comments";

/**
 * API-side comment shape: references are stored/returned as hids (the
 * herp-types base uses the populated form). Mirrors the IContext convention.
 */
export interface IComment extends OverrideKeys<ICommentBase, {
    mentions?: Hid<"User">[];
    createdBy: Hid<"User">;
    updatedBy: Hid<"User">;
}> {}

export interface ICommentInput {
    parentHid: string;
    body: string;
    /** Hid of the authoring user (stored as createdBy). */
    author?: string;
    /** Hids of mentioned users. */
    mentions?: string[];
    /** Tenant of the parent content, when tenant-scoped. */
    tenant?: string;
}

/**
 * Comment module — persistence primitives (permission-less). Permission gating
 * and author-only edit/delete live in CommentResolver. Comments are a regular
 * content entity, so persistence goes through ContentService.
 */
class CommentService {
    private static instance: CommentService;

    public static getInstance(): CommentService {
        if (!CommentService.instance) {
            CommentService.instance = new CommentService();
        }
        return CommentService.instance;
    }

    private _schema() {
        return ContentService.getInstance().getContentSchemaByName(COMMENT_BUNDLE, COMMENT_ENTITY);
    }

    /**
     * Emit the generic content-change event for a comment write. Comments are
     * persisted through the system-layer ContentService (which emits nothing),
     * so the shared `emitContentEvent` helper produces the exact payload shape
     * ContentResolver emits for resolver-side writes — ContentEventTrigger
     * workflows and the /events websocket namespace see comment writes like
     * any other content write.
     */
    private _emitContentEvent(args: {
        action: "create" | "update" | "delete";
        hid: string;
        before?: IValues;
        after: IValues;
        actor?: string;
        tenant?: string;
    }) {
        emitContentEvent({
            ...args,
            bundle: COMMENT_BUNDLE,
            entity: COMMENT_ENTITY,
        });
    }

    /** Tenant of a persisted comment, stringified for the event payload. */
    private _tenantOf(values: IValues): string | undefined {
        return values.tenant ? String(values.tenant) : undefined;
    }

    /**
     * Signal that a parent's timeline should refresh. Keyed to the parent (not
     * the comment) so the parent's timeline feed can re-fetch; versions already
     * emit content:* events for their parent.
     */
    private _emitRefresh(parentHid: string) {
        // Best-effort: a failed refresh signal must never break a comment write.
        try {
            EventLogService.getInstance().emit({
                source: ["timeline", parentHid],
                action: "refresh",
                name: "timeline:refresh",
                payload: { content: parentHid },
            });
        } catch {
            /* ignore — signal is non-critical */
        }
    }

    /** Create a comment on a content document. */
    public async create(input: ICommentInput): Promise<IComment> {
        const now = new Date();
        const values: IValues = {
            parent: input.parentHid,
            body: input.body,
            ...(input.mentions ? { mentions: input.mentions } : {}),
            ...(input.author ? { createdBy: input.author, updatedBy: input.author } : {}),
            createdAt: now,
            updatedAt: now,
            ...(input.tenant ? { tenant: input.tenant } : {}),
        };
        const created = await ContentService.getInstance().create(this._schema().build(values));
        this._emitContentEvent({
            action: "create",
            hid: created._hid.toString(),
            after: created.cloneValues(),
            actor: input.author,
            tenant: input.tenant,
        });
        this._emitRefresh(input.parentHid);
        return created.values as IComment;
    }

    /**
     * List comments matching a generic filter (oldest first / chronological).
     * The filter is built by the caller — e.g. `{ parent: { $eq: hid } }` to
     * scope to one content, or `{}` for all comments (activity views).
     */
    public async list(filterFields: IFilter["fields"] = {}): Promise<IComment[]> {
        const filter = FilterService.getInstance().getFilterSchema(this._schema()).build({ _hid: "", fields: filterFields });
        const result = await ContentService.getInstance().get(COMMENT_BUNDLE, COMMENT_ENTITY, {
            filter,
            sort: { createdAt: 1 },
        });
        return result.data.map((c) => c.cloneValues() as IComment);
    }

    /** The number of comments matching a generic filter (see {@link list}), without loading them. */
    public async count(filterFields: IFilter["fields"] = {}): Promise<number> {
        const filter = FilterService.getInstance().getFilterSchema(this._schema()).build({ _hid: "", fields: filterFields });
        const result = await ContentService.getInstance().getHids(COMMENT_BUNDLE, COMMENT_ENTITY, { limit: 1, filter });
        return result.length;
    }

    /** A single comment by id (used by the resolver for author checks). */
    public async getById(id: string): Promise<IComment | undefined> {
        const content = await ContentService.getInstance().getByNameAndId({ bundle: COMMENT_BUNDLE, entity: COMMENT_ENTITY, id });
        return content?.cloneValues() as IComment | undefined;
    }

    /** Update a comment's editable fields (body / mentions). */
    public async update(id: string, patch: { body?: string; mentions?: string[]; updatedBy?: string }): Promise<IComment> {
        const existing = await ContentService.getInstance().getByNameAndId({ bundle: COMMENT_BUNDLE, entity: COMMENT_ENTITY, id });
        const merged: IValues = {
            ...existing.values,
            ...(patch.body !== undefined ? { body: patch.body } : {}),
            ...(patch.mentions !== undefined ? { mentions: patch.mentions } : {}),
            ...(patch.updatedBy ? { updatedBy: patch.updatedBy } : {}),
            updatedAt: new Date(),
        };
        const updated = await ContentService.getInstance().update(id, this._schema().build(merged, existing.values));
        this._emitContentEvent({
            action: "update",
            hid: updated._hid.toString(),
            before: existing.cloneValues(),
            after: updated.cloneValues(),
            actor: patch.updatedBy,
            tenant: this._tenantOf(existing.values),
        });
        if (existing.values.parent) { this._emitRefresh(String(existing.values.parent)); }
        return updated.values as IComment;
    }

    /** Soft-delete a comment. */
    public async remove(id: string, updatedBy?: string): Promise<IComment> {
        const existing = await ContentService.getInstance().getByNameAndId({ bundle: COMMENT_BUNDLE, entity: COMMENT_ENTITY, id });
        const merged: IValues = {
            ...existing.values,
            deleted: true,
            ...(updatedBy ? { updatedBy } : {}),
            updatedAt: new Date(),
        };
        const removed = await ContentService.getInstance().update(id, this._schema().build(merged, existing.values));
        // Soft-delete is a "delete" on the content bus (mirrors
        // ContentResolver.deleteContent, which also persists via update).
        this._emitContentEvent({
            action: "delete",
            hid: removed._hid.toString(),
            before: existing.cloneValues(),
            after: removed.cloneValues(),
            actor: updatedBy,
            tenant: this._tenantOf(existing.values),
        });
        if (existing.values.parent) { this._emitRefresh(String(existing.values.parent)); }
        return removed.values as IComment;
    }
}

export default CommentService;
export { COMMENT_BUNDLE, COMMENT_ENTITY };
