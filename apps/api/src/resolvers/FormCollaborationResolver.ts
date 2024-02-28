import Content from "../system/content/Content";
import ContentService from "../system/content/ContentService";
import { IValues } from "../system/fields/BaseCollection";
import Schema from "../system/schemas/Schema";
import { partialSchema } from "../system/schemas/SchemaUtils";
import FormCollaboration, { IFormCollaboration } from "../system/formsCollaboration/FormCollaboration";
import FormCollaborationService from "../system/formsCollaboration/FormCollaborationService";
import { FormStateCollaborationActions } from "../system/formsCollaboration/IFormsCollaborations";
import PermissionService from "../system/permissions/PermissionService";
import User from "../system/user/User";
import FormCollaborationEventNode from "../system/workflows/nodes/nodeTypes/types/trigger/FormCollaborationEventNode";
import WorkflowTriggerService from "../system/workflowsExecution/WorkflowTriggerService";
import { isEqual } from "lodash";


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

    

    /**
     * Joins an user to a collaboration
     *
     * @param {string} collaborationId
     * @param {{user: User, formId: string, initialContent?: IValues}} data
     * @return {*}  {Promise<FormCollaboration>}
     * @memberof FormCollaborationResolver
     */
    public async join(collaborationId: string, data: {user: User, formId: string, initialContent?: IValues}): Promise<FormCollaboration> {
        const {user} = data;
        const roles = await user.getRoles();

        // check join permission
        PermissionService.getInstance().checkPermission(this.permissionJoin, roles);

        return await FormCollaborationService.getInstance().join(collaborationId, data);
    }


    /**
     * Leaves a collaboration for a user
     *
     * @param {string} collaborationId
     * @param {{user: User}} data
     * @return {*}  {Promise<FormCollaboration>}
     * @memberof FormCollaborationResolver
     */
    public async leave(collaborationId: string, data: {user: User}): Promise<FormCollaboration> {
        const {user} = data;
        const roles = await user.getRoles();

        // check join permission
        PermissionService.getInstance().checkPermission(this.permissionJoin, roles);

        return await FormCollaborationService.getInstance().leave(collaborationId, data);
    }


    /**
     * Closes a collaboration and purges all changes and editors
     *
     * @param {string} collaborationId
     * @param {{user: User}} data
     * @memberof FormCollaborationResolver
     */
    public async close(collaborationId: string, data: {user: User}) {
        const {user} = data;
        const roles = await user.getRoles();

        // check join permission
        PermissionService.getInstance().checkPermission(this.permissionJoin, roles);

        FormCollaborationService.getInstance().closeCollaboration(collaborationId);
    }
    

    /**
     * Get all data of a collaboration
     *
     * @param {string} collaborationId
     * @param {User} user
     * @return {*}  {Promise<FormCollaboration>}
     * @memberof FormCollaborationResolver
     */
    public async getFormCollaboration(collaborationId: string, user: User): Promise<IFormCollaboration> {
        const roles = await user.getRoles();

        // check join permission
        const permissionReadChecker = PermissionService.getInstance().checkPermission(this.permissionJoin, roles);
        let collaboration = FormCollaborationService.getInstance().getFormCollaboration(collaborationId);

        // get permissions for content of collaboration
        const form = await collaboration.form.getPopulatedData();
        const formEntity = await form.entity.getPopulatedData();
        const formBundle = await formEntity.bundle.getPopulatedData();
        const contentReadPermission  = PermissionService.getInstance().createPermission({
            label: "Content Permission",
            type: "allow",
            schema: `Content__${formBundle.name}__${formEntity.name}`,
            actions: ["read"]
        });
        const contentReadChecker = PermissionService.getInstance().permission(contentReadPermission, roles);
        const currentValues = await this._getValuesContent(collaborationId, user);
        const disallowedFieldPaths = contentReadChecker.getNotPermittedFieldPaths(currentValues);

        // Check every event if the user has permission to read the field path
        let events: IFormCollaboration["contextEvents"] = [];
        for (const event of collaboration.contextEvents) {
            const isDisallowed = disallowedFieldPaths.find(p => isEqual(p, event.fieldPath));
            if (!isDisallowed) {
                events.push(event);
            }
        }

        return {
            ...collaboration.getValuesSave(),
            contextEvents: events,
            initialContent: collaboration.initialContent ? permissionReadChecker.applyPermissionOnContent(collaboration.initialContent) : collaboration.initialContent,
        };
    }


    /**
     * Adds an event to a collaboration to track changes of the forms content
     *
     * @param {FormStateCollaborationActions} message
     * @param {User} user
     * @return {*}  {Promise<FormStateCollaborationActions>}
     * @memberof FormCollaborationResolver
     */
    public async addEvent(message: FormStateCollaborationActions, user: User): Promise<FormStateCollaborationActions> {
        const roles = await user.getRoles();

        this._workflowTriggerDataBefore[message.collaborationId] = await this._getValuesContent(message.collaborationId, user);

        // check change permission
        PermissionService.getInstance().checkPermission(this.permissionJoin, roles);

        // check permission on the set path
        const form = await FormCollaborationService.getInstance().getFormCollaboration(message.collaborationId).form.getPopulatedData();
        const formEntity = await form.entity.getPopulatedData();
        const formBundle = await formEntity.bundle.getPopulatedData();
        const pathPermission = PermissionService.getInstance().createPermission({
            label: "Change the value of a path",
            type: "allow",
            schema: `Content__${formBundle.name}__${formEntity.name}`,
            fields: message.fieldPath,
            actions: ["update"]
        });

        PermissionService.getInstance().checkPermission(pathPermission, roles);
        
        await FormCollaborationService.getInstance().addEvent(message);

        // trigger workflow event nodes
        if (
            message.type === "SET_VALUE" ||
            message.type === "ADD_VALUE_TO_MULTIPLE" ||
            message.type === "REMOVE_VALUE_FROM_MULTIPLE"
        ) {
            if (this._workflowTriggerTimeout[message.collaborationId]) {
                clearTimeout(this._workflowTriggerTimeout[message.collaborationId]);
            }



    
            this._workflowTriggerTimeout[message.collaborationId] = setTimeout(async () => {
                try {
                    const partialFormData = await this._getValuesContent(message.collaborationId, user);
                    const formId = new Schema("formId").load(FormCollaborationEventNode.metaDataSchema.inputs.formId).build({formId: form._hid.toString(), collaborationId: message.collaborationId});
                    await WorkflowTriggerService
                        .getInstance()
                        .trigger(
                            FormCollaborationEventNode, 
                            {
                                changed: partialFormData, 
                                unchanged: this._workflowTriggerDataBefore[message.collaborationId], 
                                formId,
                            }, 
                            user
                        );

                } catch (e) {
                    console.log("Could not trigger workflow", e);
                    return;
                }
            }, 1000);
        }

        return message;
    }

    /**
     * Checks if a Event is receivable by a user. Useful to check permission before sending events back to a user
     *
     * @param {FormStateCollaborationActions} message
     * @param {User} user
     * @return {*} 
     * @memberof FormCollaborationResolver
     */
    public async receiveEvent(message: FormStateCollaborationActions, user: User): Promise<FormStateCollaborationActions> {
        const roles = await user.getRoles();

        // check read permission
        PermissionService.getInstance().checkPermission(this.permissionRead, roles);

        // check permission on the set path
        const form = await FormCollaborationService.getInstance().getFormCollaboration(message.collaborationId).form.getPopulatedData();
        const formEntity = await form.entity.getPopulatedData();
        const formBundle = await formEntity.bundle.getPopulatedData();
        const contentReadPermission  = PermissionService.getInstance().createPermission({
            label: "Content Permission",
            type: "allow",
            schema: `Content__${formBundle.name}__${formEntity.name}`,
            actions: ["read"]
        });
        const contentReadChecker = PermissionService.getInstance().permission(contentReadPermission, roles);
        const currentValues = await this._getValuesContent(message.collaborationId, user);
        const disallowedFieldPaths = contentReadChecker.getNotPermittedFieldPaths(currentValues);

        const isDisallowed = disallowedFieldPaths.find(p => isEqual(p, message.fieldPath));
        if (!isDisallowed) {
            return message;
        }
    }


    /**
     * Get a list of all active collaborations
     *
     * @param {User} user
     * @return {*}  {Promise<Array<FormCollaboration>>}
     * @memberof FormCollaborationResolver
     */
    public async getCollaborations(user: User): Promise<Array<IFormCollaboration>> {
        const roles = await user.getRoles();

        // check read permission
        PermissionService.getInstance().checkPermission(this.permissionRead, roles);

        const collaborations = await FormCollaborationService.getInstance().getAllFormCollaborations();
        let output: Array<IFormCollaboration> = [];

        for (const collaboration of collaborations) {
            const collaborationWithPermission = await this.getFormCollaboration(collaboration.collaborationId, user);
            output.push(collaborationWithPermission);
        }

        return output;
    }


    /**
     * Get the current values of the collaboration as a simple object
     *
     * @param {string} collaborationId
     * @param {User} user
     * @return {*}  {Promise<IValues>}
     * @memberof FormCollaborationResolver
     */
     private async _getValuesContent(collaborationId: string, user: User): Promise<Content> {
        const roles = await user.getRoles();

        // check collaboration read permission
        PermissionService.getInstance().checkPermission(this.permissionRead, roles);

        const values = await FormCollaborationService.getInstance().getCurrentValues(collaborationId, {withEmptyValues: true}); // withEmptyValues is important to keep blocks and multiple fields visible in the frontend ui
        
        // check for content permissions
        const form = await FormCollaborationService.getInstance().getFormCollaboration(collaborationId).form.getPopulatedData();
        const formEntity = await form.entity.getPopulatedData();

        return partialSchema(ContentService.getInstance().getContentSchemaByName(formEntity.bundle, formEntity.name)).build(values, undefined, {keepEmptyValues: true});
    }

    /**
     * Get the current values of the collaboration as a simple object
     *
     * @param {string} collaborationId
     * @param {User} user
     * @return {*}  {Promise<IValues>}
     * @memberof FormCollaborationResolver
     */
    public async getValues(collaborationId: string, user: User): Promise<IValues> {
        const roles = await user.getRoles();
        const content = await this._getValuesContent(collaborationId, user);

        const form = await FormCollaborationService.getInstance().getFormCollaboration(collaborationId).form.getPopulatedData();
        const formEntity = await form.entity.getPopulatedData();
        const formBundle = await formEntity.bundle.getPopulatedData();
        const contentReadPermission  = PermissionService.getInstance().createPermission({
            label: "Content Permission",
            type: "allow",
            schema: `Content__${formBundle.name}__${formEntity.name}`,
            actions: ["read"]
        });
        const contentReadChecker = PermissionService.getInstance().permission(contentReadPermission, roles);
        return contentReadChecker.applyPermissionOnContent(content);
    }


    /**
     * Set new values as a object. All necessary changes will send to all participants via events. The changed object will be returned.
     *
     * @param {string} collaborationId
     * @param {IValues} values
     * @param {User} user
     * @return {*} 
     * @memberof FormCollaborationResolver
     */
    public async setValue(collaborationId: string, values: IValues, user: User, trigger: boolean = true): Promise<IValues> {
        const events = await FormCollaborationService.getInstance().getEventsFromChangeValue(collaborationId, values, user);
        
        for (const event of events) {
            await this.addEvent(event, user);
        }

        if (!trigger) {
            clearTimeout(this._workflowTriggerTimeout[collaborationId]);
        }

        return await this.getValues(collaborationId, user);
    }


}

export default FormCollaborationResolver;