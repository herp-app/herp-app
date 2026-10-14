import _ from "lodash";
import EventLogService from "../system/eventLogs/EventLogService.js";
import type EventLog from "../system/eventLogs/EventLog.js";
import type { IEventLog } from "../system/eventLogs/EventLog.js";
import PermissionService from "../system/permissions/PermissionService.js";
import { canSeeRow, ruleFor, viewerOf } from "../system/permissions/guardedEntities.js";
import type { IGuardViewer } from "../system/permissions/guardedEntities.js";
import SystemLogMessageService from "../system/systemLogMessages/SystemLogMessageService.js";
import type Role from "../system/user/Role.js";
import type User from "../system/user/User.js";
import { memoizePerKey } from "../system/utils/memoizePerKey.js";

/**
 * Whether a viewer may hear of a bus event of one source (its first source segment). A feature that
 * emits such events and knows who may learn of them registers one (see `registerEventGuard`).
 * `roleHids` are the hids of the viewer's roles, for events addressed to a role.
 */
export type EventGuard = (viewer: IGuardViewer, event: IEventLog, roleHids: ReadonlySet<string>) => boolean;

/** A user as the delivery rules see them, worked out once per user instance. */
interface IEventAudience {
    readonly roles: Array<Role>;
    readonly viewer: IGuardViewer;
    readonly roleHids: ReadonlySet<string>;
    /** Whether the user may read a content type (`Content__<bundle>__<entity>`), decided on first use. */
    readonly readableTypes: Map<string, boolean>;
}

/** The keys of a content event's `payload.data` a socket never receives (see `socketEventValues`). */
const SERVER_ONLY_CONTENT_KEYS = ["before", "after", "redactedPaths"];

/**
 * What a socket receives of a bus event. The envelope stays whole — source, action, name and
 * `payload.content` — so clients keep matching on it and refetching what changed. A content event
 * carries none of the written documents (`payload.data.before` / `after`): a subscriber of
 * `/events/content` would otherwise read every record of the type anyone writes, whatever their
 * field and row permissions, credentials included. Nor does it name the credentials a write changed
 * (`redactedPaths`): only the record's history reads those, in process. Clients refetch through the
 * content API, which masks. The rest of `payload.data` (actor, tenant, flags) stays.
 */
export function socketEventValues(event: IEventLog): IEventLog {
    if (event.source?.[0] !== "content") {
        return event;
    }
    const data = event.payload?.data;
    if (!_.isPlainObject(data)) {
        return event;
    }
    const meta = data as Record<string, unknown>;
    if (!SERVER_ONLY_CONTENT_KEYS.some((key) => key in meta)) {
        return event;
    }
    return { ...event, payload: { ...event.payload, data: _.omit(meta, SERVER_ONLY_CONTENT_KEYS) } };
}

/**
 * Permission layer over the event bus for its socket subscribers (`/events`). A subscriber hears an
 * event only while its socket has a user, and only what that user may know of:
 * - a content event when the user may read the content type (`Content__<bundle>__<entity>` read)
 *   and, on an owner-scoped guarded entity (api keys, device sessions), the row is theirs or they
 *   are privileged — without the written documents (see `socketEventValues`);
 * - an event of a source a feature guards (see `registerEventGuard`) when its guard lets the user
 *   hear of it, e.g. the live rooms of identity forms (FormCollaborationResolver);
 * - any other event as it is.
 *
 * The roles behind these decisions are loaded once per user instance, and each content type is
 * judged once per user. A refreshed token loads a new user instance (NamespaceSocket), so a role
 * change applies from the next refresh on. While the roles load, deliveries wait in bus order: an
 * event never overtakes an earlier one.
 *
 * @class EventLogResolver
 */
class EventLogResolver {
    private static instance: EventLogResolver;

    private _guards = new Map<string, EventGuard>();
    private _audiences = new WeakMap<User, Promise<IEventAudience | undefined>>();
    /** The audiences whose roles are loaded: a delivery to them is decided without waiting. */
    private _loaded = new WeakMap<User, IEventAudience>();

    private constructor() {}

    public static getInstance(): EventLogResolver {
        if (!EventLogResolver.instance) {
            EventLogResolver.instance = new EventLogResolver();
        }
        return EventLogResolver.instance;
    }

    /**
     * Names who may hear of the events of a source (the first source segment). The emitting feature
     * registers its guard before it emits, typically in its resolver's constructor; an event of a
     * source without a guard reaches every authenticated subscriber.
     */
    public registerEventGuard(source: string, guard: EventGuard): void {
        this._guards.set(source, guard);
    }

    /**
     * Hands `listener` what the user `currentUser` names may receive of each bus event under
     * `source` (a prefix of the event source; empty for all). The user is asked for each event, so a
     * socket that authenticates late receives from then on. Returns the unsubscribe.
     */
    public subscribe(source: string[], currentUser: () => User | undefined, listener: (event: IEventLog) => void): () => void {
        let active = true;
        // Deliveries still waiting for their user's roles, chained in bus order.
        let waiting: Promise<void> | undefined;

        const deliver = (event: IEventLog, audience: IEventAudience | undefined) => {
            if (active && this._mayHear(event, audience)) {
                listener(socketEventValues(event));
            }
        };

        const callback = (busEvent: EventLog) => {
            const user = currentUser();
            if (!user) {
                return;
            }
            const event = busEvent.cloneValues();
            const loaded = this._loaded.get(user);
            if (!waiting && (loaded || !this._isJudged(event))) {
                deliver(event, loaded);
                return;
            }
            const next: Promise<void> = (waiting ?? Promise.resolve())
                .then(() => this._audienceOf(user))
                .then((audience) => deliver(event, audience))
                .catch((error: unknown) => {
                    SystemLogMessageService.getInstance().logFromUnknownError(error);
                })
                .then(() => {
                    if (waiting === next) {
                        waiting = undefined;
                    }
                });
            waiting = next;
        };

        EventLogService.getInstance().on(source, callback);
        return () => {
            active = false;
            EventLogService.getInstance().off(callback);
        };
    }

    /** Whether delivering the event depends on who receives it. */
    private _isJudged(event: IEventLog): boolean {
        const kind = event.source?.[0];
        return kind === "content" || this._guards.has(kind);
    }

    /** Whether the audience may hear of the event; an audience whose roles could not be loaded hears of no judged event. */
    private _mayHear(event: IEventLog, audience: IEventAudience | undefined): boolean {
        const [kind, bundleName, entityName] = event.source ?? [];
        if (kind === "content") {
            return audience !== undefined && this._mayReadType(audience, bundleName, entityName) && this._maySeeRow(audience, event, bundleName, entityName);
        }
        const guard = this._guards.get(kind);
        if (guard) {
            return audience !== undefined && guard(audience.viewer, event, audience.roleHids);
        }
        return true;
    }

    /**
     * Whether the audience may learn of the written row: another user's api key or device session
     * does not exist for a viewer who is not privileged (see guardedEntities), so neither does its
     * change. Judged on the row as written (after, or before for a removal), before the socket copy
     * drops the documents; a row that cannot be judged is not announced.
     */
    private _maySeeRow(audience: IEventAudience, event: IEventLog, bundleName: string, entityName: string): boolean {
        const rule = ruleFor(bundleName, entityName);
        if (!rule || rule.rows !== "own") {
            return true;
        }
        const data = event.payload?.data;
        const meta = _.isPlainObject(data) ? data as Record<string, unknown> : {};
        const row = [meta.after, meta.before].find((values) => _.isPlainObject(values)) as Record<string, unknown> | undefined;
        return row !== undefined && canSeeRow(rule, audience.viewer, row);
    }

    private _mayReadType(audience: IEventAudience, bundleName: string | undefined, entityName: string | undefined): boolean {
        if (!bundleName || !entityName) {
            return false;
        }
        const type = `Content__${bundleName}__${entityName}`;
        let readable = audience.readableTypes.get(type);
        if (readable === undefined) {
            const permissionRead = PermissionService.getInstance().createPermission({
                label: `Read Content {{t(${entityName}}}`,
                type: "allow",
                schema: type,
                actions: ["read"],
            });
            readable = PermissionService.getInstance().permission(permissionRead, audience.roles).hasAccess() === true;
            audience.readableTypes.set(type, readable);
        }
        return readable;
    }

    private _audienceOf(user: User): Promise<IEventAudience | undefined> {
        return memoizePerKey(this._audiences, user, async () => {
            const roles = await user.getRoles();
            const audience: IEventAudience = {
                roles,
                viewer: viewerOf(user, roles),
                roleHids: new Set(user.roles.map((role) => String(role))),
                readableTypes: new Map(),
            };
            this._loaded.set(user, audience);
            return audience;
        }, undefined);
    }
}

export default EventLogResolver;
