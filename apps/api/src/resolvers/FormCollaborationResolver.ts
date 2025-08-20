import Content from "../system/content/Content";
import ContentService from "../system/content/ContentService";
import { IValues } from "../system/fields/BaseCollection";
import Schema from "../system/schemas/Schema";
import { partialSchema } from "../system/schemas/SchemaUtils";
import FormCollaboration from "../system/formsCollaboration/FormCollaboration";
import FormCollaborationService from "../system/formsCollaboration/FormCollaborationService";
import PermissionService from "../system/permissions/PermissionService";
import User from "../system/user/User";
import FormCollaborationEventNode from "../system/workflows/nodes/nodeTypes/types/trigger/FormCollaborationEventNode";
import WorkflowTriggerService from "../system/workflowsExecution/WorkflowTriggerService";
import { isEqual } from "lodash";
import HerpId from "../system/utils/idProvider/IdProvider";
import FormService from "../system/forms/FormService";

export interface IFormEditor {
    userId: HerpId;
}


class FormCollaborationResolver {
    private static instance: FormCollaborationResolver;
    private _workflowTriggerTimeout: {[key: string]:  NodeJS.Timeout} = {}; // Stores a timeout per collaboration to prevent spamming of triggers each event. The keys of the object are the collaboration id's
    private _workflowTriggerDataBefore: {[key: string]:  Content} = {}; // Stores the data for each collaboration before the changes of a workflow trigger comes in. The keys of the object are the collaboration id's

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
        formId: string, 
        initialContent?: IValues, 
        user: User,
    }): Promise<FormCollaboration> {  
        const {collaborationId, user, formId} = params;
        const roles = await user.getRoles();

         // check join permission
        PermissionService.getInstance().checkPermission(this.permissionJoin, roles);
    
        const collaboration = FormCollaborationService.getInstance().getCollaboration(collaborationId);

        if (!collaboration.permissionToChange) {
            await collaboration.setPermissionToChange(this.permissionChange);
        }

        if (!collaboration.permissionToRead) {
            await collaboration.setPermissionToRead(this.permissionRead);
        }

        // get permissions for content of collaboration
        const form = await FormService.getInstance().getFormById(formId);
        const formEntity = await form.entity.getPopulatedData();
        const formBundle = await formEntity.bundle.getPopulatedData();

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

        return collaboration;
    }

    // /**
    //  * Returns the state of a collaboration
    //  */
    // public async getCollaborationStateById(params: {
    //     collaborationId: string, 
    //     formId: string, 
    //     initialContent?: IValues, 
    //     user: User,
    // }): Promise<IFormStateServer> {
    //     const {user, collaborationId, formId, initialContent} = params;
    //     const roles = await user.getRoles();

    //     // check join permission
    //     PermissionService.getInstance().checkPermission(this.permissionJoin, roles);
    //     let collaboration = FormCollaborationService.getInstance().getFormCollaboration({collaborationId, formId, initialContent});

    //     // get permissions for content of collaboration
    //     const form = await collaboration.form.getPopulatedData();
    //     const formEntity = await form.entity.getPopulatedData();
    //     const formBundle = await formEntity.bundle.getPopulatedData();
    //     const contentReadPermission  = PermissionService.getInstance().createPermission({
    //         label: "Content Permission",
    //         type: "allow",
    //         schema: `Content__${formBundle.name}__${formEntity.name}`,
    //         actions: ["read"]
    //     });
    //     const contentReadChecker = PermissionService.getInstance().permission(contentReadPermission, roles);
    //     const currentValues = await this._getValuesContent(collaborationId, formId, user);
    //     const disallowedFieldPaths = contentReadChecker.getNotPermittedFieldPaths(currentValues);

    //     // Check every event if the user has permission to read the field path
    //     let events: IFormCollaboration["contextEvents"] = [];
    //     for (const event of collaboration.getContextEvents()) {
    //         const isDisallowed = disallowedFieldPaths.find(p => isEqual(p, event.fieldPath));
    //         if (!isDisallowed) {
    //             events.push(event);
    //         }
    //     }
        
    //     return {
    //         collaborationId: collaborationId,
    //         contextEvents: events,
    //         collaborators: await collaboration.getCollaborators()  as any[],
    //         presence: await collaboration.getPresence() as any[],
    //     };
    // }


    // /**
    //  * Closes a collaboration and purges all changes and editors
    //  *
    //  * @param {string} collaborationId
    //  * @param {{user: User}} data
    //  * @memberof FormCollaborationResolver
    //  */
    // public async close(collaborationId: string, data: {user: User}) {
    //     const {user} = data;
    //     const roles = await user.getRoles();

    //     // check join permission
    //     PermissionService.getInstance().checkPermission(this.permissionJoin, roles);

    //     FormCollaborationService.getInstance().closeCollaboration(collaborationId);
    // }

    
            // // comes from workflow rewrite merge 
            // this._workflowTriggerTimeout[message.collaborationId] = setTimeout(async () => {
            //     try {
            //         const partialFormData = await this._getValuesContent(message.collaborationId, user);
            //         await WorkflowTriggerService
            //             .getInstance()
            //             .trigger(
            //                 FormCollaborationEventNode, 
            //                 {
            //                     changed: partialFormData, 
            //                     unchanged: this._workflowTriggerDataBefore[message.collaborationId], 
            //                     formId: form._hid.toString(), 
            //                     collaborationId: message.collaborationId,
            //                 }, 
            //                 user
            //             );



    // /**
    //  * Get all data of a collaboration
    //  *
    //  * @param {string} collaborationId
    //  * @param {User} user
    //  * @return {*}  {Promise<FormCollaboration>}
    //  * @memberof FormCollaborationResolver
    //  */
    // public async getFormCollaboration(params: {collaborationId: string, formId: string, initialContent?: IValues, user: User}): Promise<IFormCollaboration> {
    //     const {collaborationId, formId, initialContent, user} = params;
    //     const roles = await user.getRoles();

    //     // check join permission
    //     const permissionReadChecker = PermissionService.getInstance().checkPermission(this.permissionJoin, roles);
    //     let collaboration = FormCollaborationService.getInstance().getFormCollaboration({collaborationId, formId, initialContent});

    //     // get permissions for content of collaboration
    //     const form = await collaboration.form.getPopulatedData();
    //     const formEntity = await form.entity.getPopulatedData();
    //     const formBundle = await formEntity.bundle.getPopulatedData();
    //     const contentReadPermission  = PermissionService.getInstance().createPermission({
    //         label: "Content Permission",
    //         type: "allow",
    //         schema: `Content__${formBundle.name}__${formEntity.name}`,
    //         actions: ["read"]
    //     });
    //     const contentReadChecker = PermissionService.getInstance().permission(contentReadPermission, roles);
    //     const currentValues = await this._getValuesContent(collaborationId, formId, user);
    //     const disallowedFieldPaths = contentReadChecker.getNotPermittedFieldPaths(currentValues);

    //     // Check every event if the user has permission to read the field path
    //     let events: IFormCollaboration["contextEvents"] = [];
    //     for (const event of collaboration.contextEvents) {
    //         const isDisallowed = disallowedFieldPaths.find(p => isEqual(p, event.fieldPath));
    //         if (!isDisallowed) {
    //             events.push(event);
    //         }
    //     }

    //     return {
    //         ...collaboration.getValuesSave(),
    //         contextEvents: events,
    //         initialContent: collaboration.initialContent ? permissionReadChecker.applyPermissionOnContent(collaboration.initialContent) : collaboration.initialContent,
    //     };
    // }


    // /**
    //  * Adds an event to a collaboration to track changes of the forms content
    //  *
    //  * @param {FormStateCollaborationActions} message
    //  * @param {User} user
    //  * @return {*}  {Promise<FormStateCollaborationActions>}
    //  * @memberof FormCollaborationResolver
    //  */
    // public async addEvent(params: {collaborationId: string, formId: string, message: FormStateCollaborationActions, initialContent?: IValues, user: User}): Promise<FormStateCollaborationActions> {
    //     const {collaborationId, formId, message, initialContent, user} = params;
    //     const roles = await user.getRoles();

    //     this._workflowTriggerDataBefore[message.collaborationId] = await this._getValuesContent(message.collaborationId, formId, user);

    //     // check change permission
    //     PermissionService.getInstance().checkPermission(this.permissionJoin, roles);
        
    //     // check permission on the set path
    //     const collaboration = FormCollaborationService.getInstance().getFormCollaboration({collaborationId, formId, initialContent});
    //     const form = await collaboration.form.getPopulatedData();
    //     const formEntity = await form.entity.getPopulatedData();
    //     const formBundle = await formEntity.bundle.getPopulatedData();
    //     const pathPermission = PermissionService.getInstance().createPermission({
    //         label: "Change the value of a path",
    //         type: "allow",
    //         schema: `Content__${formBundle.name}__${formEntity.name}`,
    //         fields: message.fieldPath,
    //         actions: ["update"]
    //     });

    //     PermissionService.getInstance().checkPermission(pathPermission, roles);
        
    //     collaboration.addEvent(message);
        
    //     // trigger workflow event nodes
    //     if (
    //         message.type === "SET_VALUE" ||
    //         message.type === "ADD_VALUE_TO_MULTIPLE" ||
    //         message.type === "REMOVE_VALUE_FROM_MULTIPLE"
    //     ) {
    //         if (this._workflowTriggerTimeout[message.collaborationId]) {
    //             clearTimeout(this._workflowTriggerTimeout[message.collaborationId]);
    //         }

    //         this._workflowTriggerTimeout[message.collaborationId] = setTimeout(async () => {
    //             try {
    //                 const partialFormData = await this._getValuesContent(message.collaborationId, formId, user);
    //                 const formIdBc = new Schema("formId").load(FormCollaborationEventNode.metaDataSchema.inputs.formId).build({formId: form._hid.toString(), collaborationId: message.collaborationId});
    //                 await WorkflowTriggerService
    //                     .getInstance()
    //                     .trigger(
    //                         FormCollaborationEventNode, 
    //                         {
    //                             changed: partialFormData, 
    //                             unchanged: this._workflowTriggerDataBefore[message.collaborationId], 
    //                             formId: formIdBc,
    //                         }, 
    //                         user
    //                     );

    //             } catch (e) {
    //                 console.log("Could not trigger workflow", e);
    //                 return;
    //             }
    //         }, 1000);
    //     }

    //     return message;
    // }

    // /**
    //  * Checks if a Event is receivable by a user. Useful to check permission before sending events back to a user
    //  *
    //  * @param {FormStateCollaborationActions} message
    //  * @param {User} user
    //  * @return {*} 
    //  * @memberof FormCollaborationResolver
    //  */
    // public async receiveEvent(message: FormStateCollaborationActions, formId: string, user: User): Promise<FormStateCollaborationActions> {
    //     const roles = await user.getRoles();

    //     // check read permission
    //     PermissionService.getInstance().checkPermission(this.permissionRead, roles);

    //     // check permission on the set path
    //     const form = await FormCollaborationService.getInstance().getFormCollaboration({collaborationId: message.collaborationId, formId}).form.getPopulatedData();
    //     const formEntity = await form.entity.getPopulatedData();
    //     const formBundle = await formEntity.bundle.getPopulatedData();
    //     const contentReadPermission  = PermissionService.getInstance().createPermission({
    //         label: "Content Permission",
    //         type: "allow",
    //         schema: `Content__${formBundle.name}__${formEntity.name}`,
    //         actions: ["read"]
    //     });
    //     const contentReadChecker = PermissionService.getInstance().permission(contentReadPermission, roles);
    //     const currentValues = await this._getValuesContent(message.collaborationId, formId, user);
    //     const disallowedFieldPaths = contentReadChecker.getNotPermittedFieldPaths(currentValues);

    //     const isDisallowed = disallowedFieldPaths.find(p => isEqual(p, message.fieldPath));
    //     if (!isDisallowed) {
    //         return message;
    //     }
    // }


    // /**
    //  * Get a list of all active collaborations
    //  *
    //  * @param {User} user
    //  * @return {*}  {Promise<Array<FormCollaboration>>}
    //  * @memberof FormCollaborationResolver
    //  */
    // public async getCollaborations(user: User): Promise<Array<IFormCollaboration>> {
    //     const roles = await user.getRoles();

    //     // check read permission
    //     PermissionService.getInstance().checkPermission(this.permissionRead, roles);

    //     const collaborations = await FormCollaborationService.getInstance().getAllFormCollaborations();
    //     let output: Array<IFormCollaboration> = [];

    //     for (const collaboration of collaborations) {
    //         const collaborationWithPermission = await this.getFormCollaboration({collaborationId: collaboration.collaborationId, formId: collaboration.values.form.toString(), user});
    //         output.push(collaborationWithPermission);
    //     }

    //     return output;
    // }


    // /**
    //  * Get the current values of the collaboration as a simple object
    //  *
    //  * @param {string} collaborationId
    //  * @param {User} user
    //  * @return {*}  {Promise<IValues>}
    //  * @memberof FormCollaborationResolver
    //  */
    //  private async _getValuesContent(collaborationId: string, formId: string, user: User): Promise<Content> {
    //     const roles = await user.getRoles();

    //     // check collaboration read permission
    //     PermissionService.getInstance().checkPermission(this.permissionRead, roles);

    //     const values = await FormCollaborationService.getInstance().getCurrentValues(collaborationId, {withEmptyValues: true}); // withEmptyValues is important to keep blocks and multiple fields visible in the frontend ui
        
    //     // check for content permissions
    //     const form = await FormCollaborationService.getInstance().getFormCollaboration({collaborationId, formId}).form.getPopulatedData();
    //     const formEntity = await form.entity.getPopulatedData();

    //     return partialSchema(ContentService.getInstance().getContentSchemaByName(formEntity.bundle, formEntity.name)).build(values, undefined, {keepEmptyValues: true});
    // }

    // /**
    //  * Get the current values of the collaboration as a simple object
    //  *
    //  * @param {string} collaborationId
    //  * @param {User} user
    //  * @return {*}  {Promise<IValues>}
    //  * @memberof FormCollaborationResolver
    //  */
    // public async getValues(collaborationId: string, formId: string, user: User): Promise<IValues> {
    //     const roles = await user.getRoles();
    //     const content = await this._getValuesContent(collaborationId, formId, user);

    //     const form = await FormCollaborationService.getInstance().getFormCollaboration({collaborationId, formId}).form.getPopulatedData();
    //     const formEntity = await form.entity.getPopulatedData();
    //     const formBundle = await formEntity.bundle.getPopulatedData();
    //     const contentReadPermission  = PermissionService.getInstance().createPermission({
    //         label: "Content Permission",
    //         type: "allow",
    //         schema: `Content__${formBundle.name}__${formEntity.name}`,
    //         actions: ["read"]
    //     });
    //     const contentReadChecker = PermissionService.getInstance().permission(contentReadPermission, roles);
    //     return contentReadChecker.applyPermissionOnContent(content);
    // }


    // /**
    //  * Set new values as a object. All necessary changes will send to all participants via events. The changed object will be returned.
    //  *
    //  * @param {string} collaborationId
    //  * @param {IValues} values
    //  * @param {User} user
    //  * @return {*} 
    //  * @memberof FormCollaborationResolver
    //  */
    // public async setValue(collaborationId: string, formId: string, values: IValues, user: User, trigger: boolean = true): Promise<IValues> {
    //     const events = await FormCollaborationService.getInstance().getEventsFromChangeValue(collaborationId, values, user);
        
    //     for (const event of events) {
    //         await this.addEvent({collaborationId, formId, message: event, user});
    //     }

    //     if (!trigger) {
    //         clearTimeout(this._workflowTriggerTimeout[collaborationId]);
    //     }

    //     return await this.getValues(collaborationId, formId, user);
    // }


}

export default FormCollaborationResolver;