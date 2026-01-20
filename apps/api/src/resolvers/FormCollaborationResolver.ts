import type { IValues } from "../system/fields/BaseCollection.js";
import FormCollaboration from "../system/formsCollaboration/FormCollaboration.js";
import FormCollaborationService from "../system/formsCollaboration/FormCollaborationService.js";
import PermissionService from "../system/permissions/PermissionService.js";
import User from "../system/user/User.js";
import HerpId from "../system/utils/idProvider/IdProvider.js";
import FormService from "../system/forms/FormService.js";
import EventLogService from "../system/eventLogs/EventLogService.js";
import BundleService from "../system/bundles/BundleService.js";
import EntityService from "../system/entities/EntityService.js";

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

        let collaboration = FormCollaborationService.getInstance().getCollaboration(collaborationId);
        
        const formEntity = await collaboration.entity.getPopulatedData();
        const formBundle = await collaboration.bundle.getPopulatedData();
    
        
        let isNew = false;
        if (!collaboration) {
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

        // Trigger Collaboration Events:
        if (isNew) {
            EventLogService.getInstance().emit({
                source: ["formCollaboration", formBundle.name, formEntity.name, collaborationId], 
                action: "create", 
                name: "formCollaboration:create", 
                payload: {data: collaborationId},
            });

            collaboration.onDelete(() => {
                EventLogService.getInstance().emit({
                    source: ["formCollaboration", formBundle.name, formEntity.name, collaborationId], 
                    action: "delete", 
                    name: "formCollaboration:delete", 
                    payload: {data: collaborationId},
                });
            });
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

        return result.filter(c => c.entity.toString() === entity._hid.toString() && c.bundle.toString() === bundle._hid.toString()).map(c => c.name);
    }

}

export default FormCollaborationResolver;