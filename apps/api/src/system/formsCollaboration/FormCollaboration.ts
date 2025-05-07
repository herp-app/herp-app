import BaseCollection, { IValues } from "../fields/BaseCollection";
import { IUser } from "../user/User";
import FormCollaborationSchema from "./FormCollaborationSchema";
import ReferenceValue from "../fields/fields/ReferenceValue";
import { differenceInSeconds, intervalToDuration } from "date-fns";
import { FormStateCollaborationActions } from "herp-types";


export interface IFormCollaboration extends IValues {
    type: "formCollaboration";
    collaborationId: string;
    form: ReferenceValue<"Form">;
    initialContent?: IValues;
    presence: Array<{ user: ReferenceValue<"User">; lastSeen: Date }>;
    collaborators: Array<{ user: ReferenceValue<"User">; }>;
    contextEvents: Array<FormStateCollaborationActions>;
}

type Hooks = {
    onClose: () => void,
    onEvent: (message: FormStateCollaborationActions) => Promise<void>,
    onPresentChange: (presence: IFormCollaboration["presence"]) => void,
};


/**
 * An entity that contains data and the schema
 *
 * @export
 * @class Form
 * @extends {BaseCollection}
 */
export default class FormCollaboration extends BaseCollection {

    protected _schema: FormCollaborationSchema;
    protected _values: IFormCollaboration;
    public get values(): IFormCollaboration {
        return this._values;
    }


    public readonly form: ReferenceValue<"Form">;
    public readonly collaborationId: string;
    public readonly initialContent: IValues;
    public readonly collaborators: IFormCollaboration["collaborators"];
    
    private _presence: IFormCollaboration["presence"];
    public get presence(): IFormCollaboration["presence"] {
        return this._presence;
    }
    private _lastSeenTimeout: number = 5;
    private _lastSeenInterval: NodeJS.Timeout;

    private _contextEvents: IFormCollaboration["contextEvents"];
    public get contextEvents(): IFormCollaboration["contextEvents"] {
        return this._contextEvents;
    }

    private _hooks: {
        [K in keyof Hooks]: Array<Hooks[K]>
    } = {
        onClose: [],
        onEvent: [],
        onPresentChange: [],
    };


    constructor(values: IFormCollaboration, schema: FormCollaborationSchema) {
        super(values, schema);

        this.form = values.form;
        this.initialContent = values.initialContent;
        this.collaborationId = values.collaborationId;
        this._presence = values.presence ? values.presence : [];
        this.collaborators = values.collaborators ? values.collaborators : [];
        this._contextEvents = values.contextEvents ? values.contextEvents : [];

        this._lastSeenInterval = setInterval(this._stillPresentCheck, this._lastSeenTimeout * 1000);
    }

    public on<Event extends keyof Hooks>(event: Event, callback: Hooks[Event]) {
        this._hooks[event].push(callback);
    }
    
    public off<Event extends keyof Hooks>(event: Event, callback: Hooks[Event]) {
        const index = this._hooks[event].findIndex(fn => fn === callback);
        if (index !== -1) {
            this._hooks[event].splice(index);
        }
    }


    public get schema(): FormCollaborationSchema {
        return this._schema;
    }

    getValuesSave(): IFormCollaboration {
        return super.getValuesSave() as IFormCollaboration;
    }

    /**
     * Returns all users currently present in the collaboration
     *
     * @return {*}  {Promise<Array<{
     *         user: IUser;
     *     }>>}
     * @memberof FormCollaboration
     */
    public async getPresence(): Promise<Array<{
        user: IUser;
    }>> {
        if (!this.presence) {
            return [];
        }

        return await Promise.all(this.presence.map(async (entry) => {
            return {
                ...entry,
                user: await (await entry.user.getPopulatedData()).getValuesSave() as IUser,
            };
        }));
    }
    
    
    /**
     * Returns all users contributed in the collaboration
     *
     * @return {*}  {Promise<Array<{
     *         user: IUser;
     *     }>>}
     * @memberof FormCollaboration
     */
    public async getCollaborators(): Promise<Array<{
        user: IUser;
    }>> {
        if (!this.collaborators) {
            return [];
        }

        return await Promise.all(this.collaborators.map(async (entry) => {
            return {
                ...entry,
                user: await (await entry.user.getPopulatedData()).getValuesSave() as IUser,
            };
        }));
    }

    public addContextEvent(newContextEvents: FormStateCollaborationActions) {
        this._contextEvents = [...this._contextEvents, newContextEvents];
        this._values.contextEvents = this._contextEvents;
    }

    public getContextEvents() {
        return this._contextEvents;
    }

    public pingPresent(user: ReferenceValue<"User">) {
        const index = this._presence.findIndex(p => p.user === user);

        if (index === -1) {
            this._presence.push({user, lastSeen: new Date()});
            return;
        }

        this._presence[index].lastSeen = new Date();
    }

    private _stillPresentCheck() {
        
        let stillPresentList: IFormCollaboration["presence"] = [];
        for (const present of this._presence) {
            if (differenceInSeconds(present.lastSeen, new Date()) <= this._lastSeenTimeout) {
                stillPresentList.push(present);
            }
        }

        // run hooks
        if (stillPresentList !== this._presence) {
            for (const hookFn of this._hooks.onPresentChange) {
                hookFn(this._presence);
            }
        }

        this._presence = stillPresentList;

        if (this._presence.length === 0) {
            for (const hookFn of this._hooks.onClose) {
                hookFn();
            }
            this._cleanup();
        }
    }

    private _cleanup() {
        clearInterval(this._lastSeenInterval);
    }


    /**
     * Adds a change event to a form
     *
     * @param {string} formId
     * @memberof FormsCollaborationService
     */
    public async addEvent(message: FormStateCollaborationActions) {
        // Store all events in a pipeline. This pipeline will be send to new participants
        // To prevent a lot of garbage events the following code do some cleanup
        if (message.type === "SET_FOCUS") {
            // find existing SET_FOCUS message and remove
            const indexOfFocus = this.contextEvents.findIndex(record => record.type === "SET_FOCUS" && record.userId === message.userId);
            if (indexOfFocus >= 0) {
                this.contextEvents.splice(indexOfFocus, 1);
            }
        }
        if (message.type === "SET_VALUE") {
            // find existing SET_VALUE  message and remove
            const indexOfValueChange = this.contextEvents.findIndex(record => record.type === "SET_VALUE" && record.userId === message.userId && record.fieldPath.join(".") === message.fieldPath.join("."));
            if (indexOfValueChange >= 0) {
                this.contextEvents.splice(indexOfValueChange, 1);
            }
        }
        if (message.type === "SET_BLOCK") {
            // find existing SET_BLOCK  message and remove
            const indexOfBlockChange = this.contextEvents.findIndex(record => record.type === "SET_BLOCK" && record.userId === message.userId && record.fieldPath.join(".") === message.fieldPath.join("."));
            if (indexOfBlockChange >= 0) {
                this.contextEvents.splice(indexOfBlockChange, 1);
            }
        }
        const serverMessage: FormStateCollaborationActions = {
            ...message,
            source: "server",
        };

        this.addContextEvent(serverMessage);
        
        for (const hookFn of this._hooks.onEvent) {
            await hookFn(serverMessage);
        }

        // Store user as collaborator
        if (message.userId && this.collaborators.find(editor => editor.user.toString() === message.userId) === undefined) {
            this.collaborators.push({
                user: new ReferenceValue(message.userId),
            });
        }

    }

}