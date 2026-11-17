import type { IValues } from "../system/fields/BaseCollection.js";
import type { ISchema } from "herp-types";
import type FormCollaboration from "../system/formsCollaboration/FormCollaboration.js";
import FormCollaborationService from "../system/formsCollaboration/FormCollaborationService.js";
import PermissionService from "../system/permissions/PermissionService.js";
import User from "../system/user/User.js";
import type Role from "../system/user/Role.js";
import HerpId from "../system/utils/idProvider/IdProvider.js";
import FormService from "../system/forms/FormService.js";
import EventLogService from "../system/eventLogs/EventLogService.js";
import BundleService from "../system/bundles/BundleService.js";
import EntityService from "../system/entities/EntityService.js";
import ContentService from "../system/content/ContentService.js";
import Resolver from "../system/resolver/Resolver.js";
import { isPrivileged, ruleFor, viewerOf } from "../system/permissions/guardedEntities.js";
import { hidOf } from "../system/utils/helper.js";
import { contentTypeOf, hidType } from "herp-types";
import type { IGuardRule, IGuardViewer } from "../system/permissions/guardedEntities.js";
import EventLogResolver from "./EventLogResolver.js";
import type { IEventLog } from "../system/eventLogs/EventLog.js";
import type { IListResponse } from "../system/utils/query/IQuery.js";
import PermissionError from "../system/permissions/PermissionError.js";

/**
 * @file The form collaboration resolver. It checks who may join, read and change a shared form
 * room, and it lists the rooms of an entity and sends their events. A viewer of a guarded or
 * unreadable record gets a private room. A room id names the form and, for a record, the record it
 * edits. A hosted room, such as the room of a blob-based workflow task form, uses an id that its host
 * owns. An app acting as a user never takes over the seat the user's own socket holds.
 */

/**
 * A HOSTED collaboration room: rooms whose id does not belong to a
 * registered Form — e.g. blob-based forms (workflow tasks render their form
 * from a stored blob). A host claims its ids, authorizes the joiner (throw
 * a PermissionError to refuse) and names the bundle/entity the room is
 * scoped to. Features register their host at boot — this resolver stays
 * free of feature knowledge, and any future blob-form feature becomes
 * collaboration-capable by registering a host.
 */
export interface ICollaborationHost {
    /** True when this host owns the collaboration id. */
    matches(collaborationId: string): boolean;
    /** Authorize the joiner and name the room's scope. */
    authorize(collaborationId: string, user: User): Promise<{ bundle: HerpId; entity: HerpId }>;
}

export interface IFormEditor {
    userId: HerpId;
}


class FormCollaborationResolver {
    private static instance: FormCollaborationResolver;

    private permissionChange = PermissionService.getInstance().createPermission({
        label: "Change values of a Collaboration",
        type: "allow",
        schema: `FormCollaboration`,
        actions: ["change"]
    });

    private permissionRead = PermissionService.getInstance().createPermission({
        label: "Read values of a Collaboration",
        type: "allow",
        schema: `FormCollaboration`,
        actions: ["read"]
    });

    private permissionJoin = PermissionService.getInstance().createPermission({
        label: "Join a Collaboration",
        type: "allow",
        schema: `FormCollaboration`,
        actions: ["join"]
    });

    private constructor() {
        const permissionService = PermissionService.getInstance();
        permissionService.register(this.permissionJoin);
        permissionService.register(this.permissionRead);
        permissionService.register(this.permissionChange);

        EventLogResolver.getInstance().registerEventGuard("formCollaboration", (viewer, event, _roleHids, mayRead) => this._mayHearOfRoom(viewer, event, mayRead));
    }

    /**
     * The record each open shared room edits, as stored when it was last joined, by room id: who
     * may learn of a room (its listing, its announcements) must also be allowed to read that
     * record, as its id names it. Kept until the room's delete is announced; rooms that name no
     * record, or one that cannot be loaded, are not held.
     */
    private _roomRecords = new Map<string, IValues>();

    private _parseContentScopeFromCollaborationId(collaborationId: string): {bundleName?: string; entityName?: string} {
        const segments = collaborationId.split("__");
        if (segments.length < 4) {
            return {};
        }

        if (segments[1] !== "Content") {
            return {};
        }

        const bundleName = segments[2];
        const entityWithId = segments[3];
        const entityName = entityWithId?.split(".")[0];

        if (!bundleName || !entityName) {
            return {};
        }

        return { bundleName, entityName };
    }

    public static getInstance(): FormCollaborationResolver {
        if (!FormCollaborationResolver.instance) {
            FormCollaborationResolver.instance = new FormCollaborationResolver();
        }

        return FormCollaborationResolver.instance;
    }




    public async getCollaboration(params: {
        collaborationId: string, 
        user: User,
    }): Promise<FormCollaboration> {  
        const {collaborationId, user} = params;
        const roles = await user.getRoles();

        // check join permission
        PermissionService.getInstance().checkPermission(this.permissionJoin, roles);

        // Hosted rooms (blob-based forms): the host authorizes the joiner
        // and scopes the room; there is no registered Form behind the id and
        // content permissions stay unset — the hosted form is fully visible
        // and editable to everyone the host lets in.
        const host = this._hosts.find((candidate) => candidate.matches(collaborationId));
        if (host) {
            return this._refuseSeatTakeover(await this._getHostedCollaboration(host, collaborationId, user), user);
        }

        // The room's entity: an open room's own, otherwise its form's. The guard below decides by
        // it, not by the id text alone — a create form's room (`<form>__<time>`) names no record,
        // and any id can be made up.
        const service = FormCollaborationService.getInstance();
        const open = service.getCollaboration(collaborationId);
        const form = open ? undefined : FormService.getInstance().getFormById(collaborationId.split("__")[0]);
        const roomBundle = await Resolver.resolve("Bundle", open ? open.bundle : form.bundle);
        const roomEntity = await Resolver.resolve("Entity", open ? open.entity : form.entity);

        // A viewer who is not privileged for a guarded room works in a room of their own, shared
        // with nobody else. Whatever a participant writes into a shared room lands in what the next
        // participant saves, and the first opener's document becomes the room's starting state; so
        // a participant who is not privileged could hand an administrator editing a user, or
        // creating one, a role of their choosing. In their own room the form works as it always does
        // (the same protocol, their own tabs in sync) and saves through the content API, which
        // applies the owner rules (a user's own profile, a user's own key). The joiner is not
        // refused: a refused join ends the socket's whole connection, and the client would
        // reconnect at once. Such a room is neither listed nor announced on the event bus.
        // Likewise for anyone who may not read the record a room edits (a role's record filter, an
        // own grant such as readOwn on someone else's record): the room's values are that record.
        const scope = this._roomScope(collaborationId, roomBundle.name, roomEntity.name);
        const viewer = viewerOf(user, roles);
        const record = await this._recordOf(collaborationId);
        const shared = this._sharesRoom(scope.rule, viewer) && (!record || this._mayReadRecord(record, roles, viewer));

        let collaboration: FormCollaboration;
        let isNew = false;
        if (!shared) {
            collaboration = service.getOrCreatePrivateCollaboration(collaborationId, user._hid.toString(), roomBundle._hid, roomEntity._hid);
        } else if (open) {
            collaboration = open;
        } else {
            collaboration = service.createCollaboration(collaborationId, roomBundle._hid, roomEntity._hid);
            isNew = true;
        }

        if (record && !collaboration.recordOwnership) {
            collaboration.setRecordOwnership({ _hid: hidOf(record._hid), createdBy: hidOf(record.createdBy) });
        }
        if (record && shared) {
            this._roomRecords.set(collaborationId, record);
        }

        if (!collaboration.permissionToChange) {
            await collaboration.setPermissionToChange(this.permissionChange);
        }

        if (!collaboration.permissionToRead) {
            await collaboration.setPermissionToRead(this.permissionRead);
        }

        // get permissions for content of collaboration
        if (!collaboration.permissionContentRead) {
            const contentReadPermission  = PermissionService.getInstance().createPermission({
                label: "Content Permission",
                type: "allow",
                schema: contentTypeOf(roomBundle.name, roomEntity.name),
                actions: ["read"]
            });

            collaboration.setPermissionContentRead(contentReadPermission);
        }

        if (!collaboration.permissionContentChange) {
            const contentUpdatePermission  = PermissionService.getInstance().createPermission({
                label: "Content Permission",
                type: "allow",
                schema: contentTypeOf(roomBundle.name, roomEntity.name),
                actions: ["update"]
            });
            collaboration.setPermissionContentChange(contentUpdatePermission);
        }

        if (!collaboration.contentFieldSchema) {
            try {
                const contentSchema = ContentService.getInstance()
                    .getContentSchemaByName(roomBundle.name, roomEntity.name);
                collaboration.setContentFieldSchema(contentSchema.getDefinition() as unknown as ISchema);
            } catch (e) {
                // Content schema not available — setValues will fall back to forEachValueDeep
            }
        }

        // Trigger Collaboration Events: announced under the room's scope type, which the /events
        // guard reads back (see _mayHearOfRoom).
        if (isNew) {
            EventLogService.getInstance().emit({
                source: ["formCollaboration", scope.bundleName, scope.entityName, collaborationId], 
                action: "create", 
                name: "formCollaboration:create", 
                payload: {data: collaborationId},
            });

            collaboration.onDelete(() => {
                EventLogService.getInstance().emit({
                    source: ["formCollaboration", scope.bundleName, scope.entityName, collaborationId], 
                    action: "delete", 
                    name: "formCollaboration:delete", 
                    payload: {data: collaborationId},
                });
                this._roomRecords.delete(collaborationId);
            });
        }

        return this._refuseSeatTakeover(collaboration, user);
    }

    /**
     * A room seats its participants by user hid, so an app acting as the user (a delegated request)
     * would sit in the seat the user's own socket holds — with that socket's uncapped rights. Such a
     * request is refused; on its own it joins and leaves like any REST caller.
     */
    private _refuseSeatTakeover(collaboration: FormCollaboration, user: User): FormCollaboration {
        if (user.actingApp !== undefined && collaboration.users.has(user._hid.toString())) {
            throw new PermissionError(this.permissionJoin);
        }
        return collaboration;
    }

    private _hosts: ICollaborationHost[] = [];

    /** Register a host for rooms without a registered Form (see
     *  {@link ICollaborationHost}). Idempotent per host instance. */
    public registerCollaborationHost(host: ICollaborationHost): void {
        if (this._hosts.includes(host)) { return; }
        this._hosts.push(host);
    }

    private async _getHostedCollaboration(host: ICollaborationHost, collaborationId: string, user: User): Promise<FormCollaboration> {
        const scope = await host.authorize(collaborationId, user);
        let collaboration = FormCollaborationService.getInstance().getCollaboration(collaborationId);
        if (!collaboration) {
            collaboration = FormCollaborationService.getInstance().createCollaboration(collaborationId, scope.bundle, scope.entity);
        }
        return collaboration;
    }

    /**
     * The type a room is guarded and announced under: its form's own type when that is guarded,
     * otherwise the record type its id names, otherwise its form's. A room of a user, a role, a
     * tenant, an api key or a device session is administration. Joining, listing and the /events
     * guard all decide by this one type; the guard reads it back from the announcement's source.
     */
    private _roomScope(collaborationId: string, formBundleName: string, formEntityName: string): { bundleName: string; entityName: string; rule: IGuardRule | undefined } {
        const byForm = ruleFor(formBundleName, formEntityName) !== undefined;
        const named = byForm ? {} : this._parseContentScopeFromCollaborationId(collaborationId);
        const bundleName = named.bundleName ?? formBundleName;
        const entityName = named.entityName ?? formEntityName;
        return { bundleName, entityName, rule: ruleFor(bundleName, entityName) };
    }

    /**
     * The record a room edits, as stored: its id names it after the form
     * (`<form>__Content__<bundle>__<entity>.<id>`). Undefined for a room that names none (a create
     * form's, `<form>__<time>`) and for a record that cannot be loaded.
     */
    private async _recordOf(collaborationId: string): Promise<IValues | undefined> {
        const { bundleName, entityName } = this._parseContentScopeFromCollaborationId(collaborationId);
        const recordHid = collaborationId.split("__").slice(1).join("__");
        if (!bundleName || !entityName || !recordHid.includes(".")) {
            return undefined;
        }
        try {
            const loaded = await ContentService.getInstance().getByNameAndId({ bundle: bundleName, entity: entityName, id: recordHid });
            return loaded?.values?._hid ? loaded.cloneValues() : undefined;
        } catch {
            return undefined;
        }
    }

    /** Whether the viewer may read a record: the read permission of its type, own grants and record filters included. */
    private _mayReadRecord(record: IValues, roles: Array<Role>, viewer: IGuardViewer): boolean {
        const permissionRead = PermissionService.getInstance().createPermission({
            label: "Read the record of a Collaboration",
            type: "allow",
            schema: hidType(hidOf(record._hid)),
            actions: ["read"],
        });
        return PermissionService.getInstance().permission(permissionRead, roles, viewer).hasAccessStrict(record);
    }

    /** Whether a viewer works in the shared room of a scope: where no guard rule applies, or when privileged for it. */
    private _sharesRoom(rule: IGuardRule | undefined, viewer: IGuardViewer): boolean {
        return !rule || isPrivileged(rule, viewer);
    }

    /**
     * Whether an open room is listed to a viewer: when they would share it (see _roomScope) and may
     * read the record it edits (see _roomRecords).
     */
    private async _listsRoom(room: FormCollaboration, roles: Array<Role>, viewer: IGuardViewer): Promise<boolean> {
        const roomBundle = await Resolver.resolve("Bundle", room.bundle);
        const roomEntity = await Resolver.resolve("Entity", room.entity);
        const record = this._roomRecords.get(room.name);
        return this._sharesRoom(this._roomScope(room.name, roomBundle.name, roomEntity.name).rule, viewer)
            && (!record || this._mayReadRecord(record, roles, viewer));
    }

    /**
     * Who hears of a room on /events: whoever would share it, judged by the scope type it is
     * announced under (`source` is `["formCollaboration", <bundle>, <entity>, <room id>]`), and may
     * read the record it edits (see _roomRecords). A delivery that waits for its user's roles past
     * the room's delete finds no record held and is judged by the scope type alone.
     */
    private _mayHearOfRoom(viewer: IGuardViewer, event: IEventLog, mayRead: (record: IValues) => boolean): boolean {
        const [, bundleName, entityName, roomId] = event.source;
        const record = roomId ? this._roomRecords.get(roomId) : undefined;
        return this._sharesRoom(bundleName && entityName ? ruleFor(bundleName, entityName) : undefined, viewer)
            && (!record || mayRead(record));
    }

    /** The ids of the shared live rooms of a content type the user would work in, as a list response. */
    public async getCollaborationsIdsByBundleAndEntityNames(params: {bundleName: string, entityName: string, user: User}): Promise<IListResponse<string>> {
        const {bundleName, entityName, user} = params;
        const roles = await user.getRoles();

        PermissionService.getInstance().checkPermission(this.permissionRead, roles);

        // Only the shared rooms a viewer would work in are listed: their ids name the records being
        // edited. A viewer who is not privileged for a guarded type shares none of its rooms.
        const viewer = viewerOf(user, roles);
        if (!this._sharesRoom(ruleFor(bundleName, entityName), viewer)) {
            return { data: [], length: 0 };
        }

        const bundle = await BundleService.getInstance().getBundleByName(bundleName);
        const entity = await EntityService.getInstance().getEntities().data.find(e => e.name === entityName);

        const result = await FormCollaborationService.getInstance().getCollaborations();
        const expectedPrefix = `__${contentTypeOf(bundleName, entityName)}.`;

        const candidates = result.filter(c => {
            if (c.entity.toString() === entity._hid.toString() && c.bundle.toString() === bundle._hid.toString()) {
                return true;
            }

            // Backward-compatible fallback: derive scope from collaboration id itself.
            return c.name.includes(expectedPrefix);
        });

        // Each room by its own scope (see _roomScope): a room of another form can be guarded where
        // the requested type is not.
        const ids: string[] = [];
        for (const room of candidates) {
            if (await this._listsRoom(room, roles, viewer)) {
                ids.push(room.name);
            }
        }
        return { data: ids, length: ids.length };
    }

}

export default FormCollaborationResolver;
