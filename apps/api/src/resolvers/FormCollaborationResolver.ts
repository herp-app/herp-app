import type { IValues } from "../system/fields/BaseCollection.js";
import type { ISchema } from "herp-types";
import FormCollaboration from "../system/formsCollaboration/FormCollaboration.js";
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

        let collaboration = FormCollaborationService.getInstance().getCollaboration(collaborationId);
        
        
        let isNew = false;
        if (!collaboration) {
            const [formId] = collaborationId.split("__");
            const form = FormService.getInstance().getFormById(formId);
            const formBundle = await Resolver.resolve("Bundle", form.bundle);
            const formEntity = await Resolver.resolve("Entity", form.entity);
            collaboration = FormCollaborationService.getInstance().createCollaboration(collaborationId, formBundle._hid, formEntity._hid);
            isNew = true;
        }

        if (!collaboration.permissionToChange) {
            await collaboration.setPermissionToChange(this.permissionChange);
        }

        if (!collaboration.permissionToRead) {
            await collaboration.setPermissionToRead(this.permissionRead);
        }

        // get permissions for content of collaboration
        const formEntity = await Resolver.resolve("Entity", collaboration.entity);
        const formBundle = await Resolver.resolve("Bundle", collaboration.bundle);

        if (!collaboration.permissionContentRead) {
            const contentReadPermission  = PermissionService.getInstance().createPermission({
                label: "Content Permission",
                type: "allow",
                schema: `Content__${formBundle.name}__${formEntity.name}`,
                actions: ["read"]
            });

            collaboration.setPermissionContentRead(contentReadPermission);
        }

        if (!collaboration.permissionContentChange) {
            const contentUpdatePermission  = PermissionService.getInstance().createPermission({
                label: "Content Permission",
                type: "allow",
                schema: `Content__${formBundle.name}__${formEntity.name}`,
                actions: ["update"]
            });
            collaboration.setPermissionContentChange(contentUpdatePermission);
        }

        if (!collaboration.contentFieldSchema) {
            try {
                const contentSchema = ContentService.getInstance()
                    .getContentSchemaByName(formBundle.name, formEntity.name);
                collaboration.setContentFieldSchema(contentSchema.getDefinition() as unknown as ISchema);
            } catch (e) {
                // Content schema not available — setValues will fall back to forEachValueDeep
            }
        }

        // Trigger Collaboration Events:
        if (isNew) {
            const parsedScope = this._parseContentScopeFromCollaborationId(collaborationId);
            const eventBundleName = parsedScope.bundleName ?? formBundle.name;
            const eventEntityName = parsedScope.entityName ?? formEntity.name;

            EventLogService.getInstance().emit({
                source: ["formCollaboration", eventBundleName, eventEntityName, collaborationId], 
                action: "create", 
                name: "formCollaboration:create", 
                payload: {data: collaborationId},
            });

            collaboration.onDelete(() => {
                EventLogService.getInstance().emit({
                    source: ["formCollaboration", eventBundleName, eventEntityName, collaborationId], 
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

    public async getCollaborationsIdsByBundleAndEntityNames(params: {bundleName: string, entityName: string, user: User}): Promise<string[]> {
        const {bundleName, entityName, user} = params;
        const roles = await user.getRoles();

        PermissionService.getInstance().checkPermission(this.permissionRead, roles);

        const bundle = await BundleService.getInstance().getBundleByName(bundleName);
        const entity = await EntityService.getInstance().getEntities().data.find(e => e.name === entityName);

        const result = await FormCollaborationService.getInstance().getCollaborations();
        const expectedPrefix = `__Content__${bundleName}__${entityName}.`;

        return result
            .filter(c => {
                if (c.entity.toString() === entity._hid.toString() && c.bundle.toString() === bundle._hid.toString()) {
                    return true;
                }

                // Backward-compatible fallback: derive scope from collaboration id itself.
                return c.name.includes(expectedPrefix);
            })
            .map(c => c.name);
    }

}

export default FormCollaborationResolver;
