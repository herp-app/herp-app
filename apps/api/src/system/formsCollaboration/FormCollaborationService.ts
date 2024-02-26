import { IValues } from "../fields/BaseCollection";
import User from "../user/User";
import FormCollaboration  from "./FormCollaboration";
import { FormStateCollaborationActions, IFormStateCollaborationActionAddMultiple, IFormStateCollaborationActionBlock, IFormStateCollaborationActionRemoveMultiple, IFormStateCollaborationActionValue } from "./IFormsCollaborations";
import FormCollaborationSchema from "./FormCollaborationSchema";
import ReferenceValue from "../fields/fields/ReferenceValue";
import * as _ from "lodash";
import { FieldPath } from "../schemas/ISchema";
import ContentService from "../content/ContentService";
import { getFieldByPath } from "../schemas/SchemaUtils";
import Field from "../fields/Field";
import FieldBlock from "../fields/fields/FieldBlock";
import { isOfType } from "../utils/helper";

class FormCollaborationService {
    private static instance: FormCollaborationService;
    
    // holds the actual active forms
    private _forms: {[key: string]: FormCollaboration} = {};
    private _hooks: {
        onClose: Array<(collaborationId: string) => void>,
        onEvent: Array<(message: FormStateCollaborationActions) => Promise<void>>,
    } = {
        onClose: [],
        onEvent: [],
    };

    private constructor() {}

    public static getInstance(): FormCollaborationService {
        if (!FormCollaborationService.instance) {
            FormCollaborationService.instance = new FormCollaborationService();
        }
        return FormCollaborationService.instance;
    }

    /**
     * Loads a collaboration from the database or initiates the state of a new collaboration
     *
     * @private
     * @memberof FormsCollaborationService
     */
     private async _loadCollaboration(props: {
         collaborationId: string,
         formId: string,
         initialContent?: IValues,
     }): Promise<FormCollaboration> {
         const { collaborationId, formId, initialContent } = props;

         // @todo validate the initial content here by loading the entity schema from the form id and building a BC of the initial content. This is for stability and safety reasons

        if (!this._forms[collaborationId]) {
            this._forms[collaborationId] = new FormCollaborationSchema().build({
                type: "formCollaboration",
                collaborationId,
                presence: [],
                contextEvents: [],
                collaborators: [],
                initialContent,
                form: new ReferenceValue(formId),
            });

            return this._forms[collaborationId];
        }

        // If collaboration exists already we have to check if the given data like formId or content is identical
        if (formId !== this._forms[collaborationId].form.toString()) {
            throw new Error(`The collaborationId ${collaborationId} is used with a different formId. Something went wrong.`);
        }

        return this._forms[collaborationId];
    }


    /**
     * Gets the collaboration state of a given formId
     *
     * @param {string} collaborationId
     * @return {*}  {IFormCollaborationState}
     * @memberof FormsCollaborationService
     */
    public getFormCollaboration(collaborationId: string): FormCollaboration {
        if (this._forms.hasOwnProperty(collaborationId)) {
            return this._forms[collaborationId];
        }
        throw new Error(`There is no ongoing collaboration with the id ${collaborationId}. Please join a collaboration first.`);
    }


    /**
     * Returns all active collaborations
     *
     * @return {*}  {Array<FormCollaboration>}
     * @memberof FormCollaborationService
     */
    public getAllFormCollaborations(): Array<FormCollaboration> {
        return Object.entries(this._forms).map(([key, entry]) => entry);
    }
    
    /**
     * Joins a User to the collaboration
     *
     * @param {string} formId identifier of the related form
     * @param {string} collaborationId identifier of the content to separate. this id can randomly be chosen
     * @param {User} user the user to join
     * @memberof FormsCollaborationService
     */
    public async join(collaborationId: string, data: {user: User, formId: string, initialContent?: IValues}): Promise<FormCollaboration> {
        const {user, formId, initialContent} = data;
        const collaboration = await this._loadCollaboration({collaborationId, formId, initialContent});
        
        if (collaboration.presence.find(editor => editor.user.toString() === user._hid.toString()) !== undefined) {
            return collaboration;
        }

        let update = collaboration.values;
        const newPresenceUser = new ReferenceValue<"User">(user._hid.toString());
        newPresenceUser.setPopulatedData(user);

        // join the users data to the room
        this._forms[collaborationId] = collaboration.schema.build(
            {
                ...update,
                presence: [
                    ...update.presence ? update.presence : [],  
                    { user: newPresenceUser, }
                ]
            },
            update,
        );

        return this._forms[collaborationId];
    }


    /**
     * Leave a User from a collaboration
     *
     * @param {string} formId identifier of the related form
     * @param {string} collaborationId identifier of the content to separate. this id can randomly be chosen
     * @param {User} user the user to join
     * @memberof FormsCollaborationService
     */
    public async leave(collaborationId: string, data: {user: User}): Promise<FormCollaboration> {
        const {user} = data;
        if (!this._forms[collaborationId]) {
            return;
        }
        const collaboration = this._forms[collaborationId];
        const update = collaboration.getValuesSave();
        
        // remove the user from the presence list
        const newCollaboration = collaboration.schema.build(
            {
                ...update,
                presence: update.presence ? update.presence.filter(editor => editor.user.toString() !== user._hid.toString()) : [],
            },
        );

        this._forms[collaborationId] = newCollaboration;

        // delete collaboration records if the last editor leaves
        if (newCollaboration.presence.length === 0) {
            delete this._forms[collaborationId];
        }
        
        return newCollaboration;
    }


    /**
     * Adds a change event to a form
     *
     * @param {string} formId
     * @memberof FormsCollaborationService
     */
    public async addEvent(message: FormStateCollaborationActions) {
        if (!this._forms[message.collaborationId]) {
            return;
        }

        // Store all events in a pipeline. This pipeline will be send to new participants
        // To prevent a lot of garbage events the following code do some cleanup
        if (message.type === "SET_FOCUS") {
            // find existing SET_FOCUS message and remove
            const indexOfFocus = this._forms[message.collaborationId].contextEvents.findIndex(record => record.type === "SET_FOCUS" && record.userId === message.userId);
            if (indexOfFocus >= 0) {
                this._forms[message.collaborationId].contextEvents.splice(indexOfFocus, 1);
            }
        }
        if (message.type === "SET_VALUE") {
            // find existing SET_VALUE  message and remove
            const indexOfValueChange = this._forms[message.collaborationId].contextEvents.findIndex(record => record.type === "SET_VALUE" && record.userId === message.userId && record.fieldPath.join(".") === message.fieldPath.join("."));
            if (indexOfValueChange >= 0) {
                this._forms[message.collaborationId].contextEvents.splice(indexOfValueChange, 1);
            }
        }
        if (message.type === "SET_BLOCK") {
            // find existing SET_BLOCK  message and remove
            const indexOfBlockChange = this._forms[message.collaborationId].contextEvents.findIndex(record => record.type === "SET_BLOCK" && record.userId === message.userId && record.fieldPath.join(".") === message.fieldPath.join("."));
            if (indexOfBlockChange >= 0) {
                this._forms[message.collaborationId].contextEvents.splice(indexOfBlockChange, 1);
            }
        }
        const serverMessage: FormStateCollaborationActions = {
            ...message,
            source: "server",
        };

        this._forms[message.collaborationId].addContextEvent(serverMessage);
        
        for (const hookFn of this._hooks.onEvent) {
            await hookFn(serverMessage);
        }

        // Store user as collaborator
        if (message.userId && this._forms[message.collaborationId].collaborators.find(editor => editor.user.toString() === message.userId) === undefined) {
            this._forms[message.collaborationId].collaborators.push({
                user: new ReferenceValue(message.userId),
            });
        }

    }


    /**
     * returns a IValue of the current form values
     *
     * @memberof FormsCollaborationService
     */
    public async getCurrentValues(collaborationId: string, options?: {withEmptyValues?: boolean}): Promise<IValues> {
        if (!this._forms[collaborationId]) {
            return;
        }
        const collaboration = this._forms[collaborationId];
        let data = _.cloneDeep(collaboration.initialContent ? collaboration.initialContent : {});

        for (const event of collaboration.contextEvents) {
            if (event.type === "SET_VALUE") {
                _.set(data, event.fieldPath, _.cloneDeep(event.value));
            }

            if (event.type === "ADD_VALUE_TO_MULTIPLE") {
                if (!_.has(data, event.fieldPath)) {
                    _.set(data, event.fieldPath, []);
                }
                const multipleValues = _.get(data, event.fieldPath);
                if (Array.isArray(multipleValues)) {
                    if (event.value) {
                        _.set(data, event.fieldPath, _.cloneDeep([...multipleValues, event.value]));
                    } 
                    if (!event.value && options?.withEmptyValues) {
                        _.set(data, event.fieldPath, _.cloneDeep([...multipleValues, null]));
                    }
                }
            }

            if (event.type === "REMOVE_VALUE_FROM_MULTIPLE") {
                const fieldPathArray = event.fieldPath.slice(0, event.fieldPath.length - 1);
                const index: number = Number(event.fieldPath[event.fieldPath.length - 1]);
                _.set(data, fieldPathArray, _.remove(_.get(data, fieldPathArray), (v, i) => i !== index ));
            }
        }

        // Remove all block events unselected keys
        for ( const event of collaboration.contextEvents.filter(item => item.type === "SET_BLOCK")) {
            if (isOfType<IFormStateCollaborationActionBlock>(event, "selectedKey")) {
                const completeObject = _.get(data, event.fieldPath);

                // Case: Key is selected but no sub value is filled
                if (completeObject && !completeObject.hasOwnProperty(event.selectedKey)) {
                    _.set(data, event.fieldPath, {[event.selectedKey]: undefined});
                }
                // Case: Key is selected and sub values are filled
                if (completeObject && completeObject.hasOwnProperty(event.selectedKey)) {
                    const blockObject = _.pick(completeObject, event.selectedKey);
                    _.set(data, event.fieldPath, blockObject);
                }
            }
        }

        return data;
    }

    /**
     * Sets new values as a partial IValue to the form
     * transforms changed values into contextEvents
     *
     * @memberof FormsCollaborationService
     */
    public async getEventsFromChangeValue(collaborationId: string, content: IValues, user: User): Promise<FormCollaboration["contextEvents"]> {
        if (!this._forms[collaborationId]) {
            return [];
        }
        
        const collaboration = this._forms[collaborationId];
        const entity = (await (await collaboration.form.getPopulatedData()).entity.getPopulatedData());
        const entitySchema = ContentService.getInstance().getContentSchemaByName(entity.bundle, entity.name);
        let events: FormCollaboration["contextEvents"] = [];
        const currentContent = await this.getCurrentValues(collaborationId, {withEmptyValues: true});

        const runner = async (level: IValues, path: FieldPath, schemaPath: FieldPath) => {
            for (const [fieldName, value] of Object.entries(level)) {
                const fieldPath = [...path, fieldName];
                const fieldSchemaPath = [...schemaPath, fieldName];
                const currentValue = _.get(currentContent, fieldPath);
                const meta: FormStateCollaborationActions["meta"] = {setValue: true};
                
                if (Array.isArray(value) && (!currentValue || Array.isArray(currentValue))) {
                    const currentLength = currentValue ? currentValue.length : 0;
                    // current value exists so check the values for changes

                    for (const [index, item] of value.entries()) {
                        // If object check subvalues
                        if (index < currentLength && typeof item === "object") {
                            await runner(item, [...fieldPath, index.toString()], [...fieldSchemaPath, "items", "fields"]);
                            continue;
                        }

                        // if single value proceed:
                        if (index < currentLength && !_.isEqual(value[index], currentValue[index])) {
                                const messageValue: IFormStateCollaborationActionValue = {
                                    collaborationId,
                                    fieldPath: [...fieldPath, index.toString()],
                                    source: "local",
                                    type: "SET_VALUE",
                                    value: item,
                                    userId: user._hid.toString(),
                                    meta,
                                };
                                
                                events.push(messageValue);
                        }

                        // longer than currentValue means adding values to array
                        if (index >= currentLength) {
                            const messageAdd: IFormStateCollaborationActionAddMultiple = {
                                collaborationId,
                                fieldPath: fieldPath,
                                schemaPath: fieldSchemaPath,
                                source: "local",
                                type: "ADD_VALUE_TO_MULTIPLE",
                                value: item,
                                userId: user._hid.toString(),
                                meta,
                            };
                            events.push(messageAdd);
                        }
                    }

                    // Remove values
                    if (currentLength > value.length) {
                        // it is important to first remove the last elements of the array. this prevents index switching.
                        for (let i = currentLength - 1; i >= value.length; i--) {
                            const messageAdd: IFormStateCollaborationActionRemoveMultiple = {
                                collaborationId,
                                fieldPath: [...fieldPath, i.toString()],
                                schemaPath: fieldSchemaPath,
                                source: "local",
                                type: "REMOVE_VALUE_FROM_MULTIPLE",
                                userId: user._hid.toString(),
                                meta,
                            };
                            events.push(messageAdd);
                        }
                    }
                    continue;
                }

                if (typeof value === "object") {
                    let field: Field = getFieldByPath(entitySchema, fieldSchemaPath);

                    if (field && field instanceof FieldBlock) {
                        const valueBlock = level[fieldPath[fieldPath.length - 1]] as IValues;

                        if (Object.keys(valueBlock).filter(item => !item.startsWith("_")).length < 1) {
                            continue;
                        }

                        const selectedBlock = Object.keys(valueBlock).filter(item => !item.startsWith("_"))[0];

                        const messageValue: IFormStateCollaborationActionBlock = {
                            collaborationId,
                            fieldPath,
                            source: "local",
                            type: "SET_BLOCK",
                            selectedKey: selectedBlock,
                            userId: user._hid.toString(),
                            meta,
                        };
                        
                        events.push(messageValue);
                    }

                    runner(level[fieldPath[fieldPath.length - 1]] as IValues, fieldPath, [...fieldSchemaPath, "fields"]);
                    continue;
                }

                // process the value
                const valuesContentInitial = _.get(currentContent, fieldPath);
                if (!_.isEqual(valuesContentInitial , value)) {
                    const messageValue: IFormStateCollaborationActionValue = {
                        collaborationId,
                        fieldPath: fieldPath,
                        source: "local",
                        type: "SET_VALUE",
                        value,
                        userId: user._hid.toString(),
                        meta,
                    };

                    events.push(messageValue);
                }
             }
        };

        await runner(content, [], []);

        return events;
    } 


    /**
     * Removes all records of a form. This is useful when a form was saved or processed
     *
     * @memberof FormsCollaborationService
     */
    public closeCollaboration(collaborationId: string) {
        delete this._forms[collaborationId];

        for (const hook of this._hooks.onClose) {
            hook(collaborationId);
        }
    }


    /**
     * Removes all records of all form. This is useful when a form was saved or processed
     *
     * @memberof FormsCollaborationService
     */
    public closeAllCollaborations() {
        for (const [collaborationId] of Object.entries(this._forms)) {
            this.closeCollaboration(collaborationId);
        }
    }
    
    // HOOKS

    /**
     * Adds a hook callback fired on onClear events
     *
     * @param {(collaborationId: string) => void} callback
     * @memberof FormCollaborationService
     */
    public onClose(callback: (collaborationId: string) => void) {
        this._hooks.onClose.push(callback);
    }

    public onEvent(callback: (message: FormStateCollaborationActions) => Promise<void>) {
        this._hooks.onEvent.push(callback);
    }

}

export default FormCollaborationService;