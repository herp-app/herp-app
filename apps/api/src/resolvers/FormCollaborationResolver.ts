import type { IValues } from "../system/fields/BaseCollection.js";
import type { ISchema } from "herp-types";
import type FormCollaboration from "../system/formsCollaboration/FormCollaboration.js";
import FormCollaborationService from "../system/formsCollaboration/FormCollaborationService.js";
import PermissionService from "../system/permissions/PermissionService.js";
import User from "../system/user/User.js";
import HerpId from "../system/utils/idProvider/IdProvider.js";
import FormService from "../system/forms/FormService.js";
import EventLogService from "../system/eventLogs/EventLogService.js";
import BundleService from "../system/bundles/BundleService.js";
import EntityService from "../system/entities/EntityService.js";
import ContentService from "../system/content/ContentService.js";
import Resolver from "../system/resolver/Resolver.js";
import { isPrivileged, ruleFor, viewerOf } from "../system/permissions/guardedEntities.js";
import type { IGuardRule, IGuardViewer } from "../system/permissions/guardedEntities.js";
import EventLogResolver from "./EventLogResolver.js";
import type { IEventLog } from "../system/eventLogs/EventLog.js";
import type { IListResponse } from "../system/utils/query/IQuery.js";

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

        EventLogResolver.getInstance().registerEventGuard("formCollaboration", (viewer, event) => this._mayHearOfRoom(viewer, event));
    }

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
            return this._getHostedCollaboration(host, collaborationId, user);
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
        const scope = this._roomScope(collaborationId, roomBundle.name, roomEntity.name);
        const shared = this._sharesRoom(scope.rule, viewerOf(user, roles));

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
                schema: `Content__${roomBundle.name}__${roomEntity.name}`,
                actions: ["read"]
            });

            collaboration.setPermissionContentRead(contentReadPermission);
        }

        if (!collaboration.permissionContentChange) {
            const contentUpdatePermission  = PermissionService.getInstance().createPermission({
                label: "Content Permission",
                type: "allow",
                schema: `Content__${roomBundle.name}__${roomEntity.name}`,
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
            });
        }

        return collaboration;
    }

    private _hosts: ICollaborationHost[] = [];

    /** Register a host for rooms without a registered Form (see
     *  {@link ICollaborationHost}). Idempotent per host instance. */
    public registerCollaborationHost(host: ICollaborationHost): void {
        if (this._hosts.includes(host)) return;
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

    /** Whether a viewer works in the shared room of a scope: where no guard rule applies, or when privileged for it. */
    private _sharesRoom(rule: IGuardRule | undefined, viewer: IGuardViewer): boolean {
        return !rule || isPrivileged(rule, viewer);
    }

    /** Whether an open room is listed to a viewer: when they would share it (see _roomScope). */
    private async _listsRoom(room: FormCollaboration, viewer: IGuardViewer): Promise<boolean> {
        const roomBundle = await Resolver.resolve("Bundle", room.bundle);
        const roomEntity = await Resolver.resolve("Entity", room.entity);
        return this._sharesRoom(this._roomScope(room.name, roomBundle.name, roomEntity.name).rule, viewer);
    }

    /**
     * Who hears of a room on /events: whoever would share it, judged by the scope type it is
     * announced under (`source` is `["formCollaboration", <bundle>, <entity>, <room id>]`).
     */
    private _mayHearOfRoom(viewer: IGuardViewer, event: IEventLog): boolean {
        const [, bundleName, entityName] = event.source;
        return this._sharesRoom(bundleName && entityName ? ruleFor(bundleName, entityName) : undefined, viewer);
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
        const expectedPrefix = `__Content__${bundleName}__${entityName}.`;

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
            if (await this._listsRoom(room, viewer)) {
                ids.push(room.name);
            }
        }
        return { data: ids, length: ids.length };
    }

}

export default FormCollaborationResolver;
