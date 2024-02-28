import BaseCollection, { IValues } from "../fields/BaseCollection";
import User, { IUser } from "../user/User";
import FormCollaborationSchema from "./FormCollaborationSchema";
import { FormStateCollaborationActions } from "./IFormsCollaborations";
import Form, { IForm } from "../forms/Form";
import ReferenceValue from "../fields/fields/ReferenceValue";


export interface IFormCollaboration extends IValues {
    type: "formCollaboration";
    collaborationId: string;
    form: ReferenceValue<"Form">;
    initialContent?: IValues;
    presence: Array<{ user: ReferenceValue<"User">; }>;
    collaborators: Array<{ user: ReferenceValue<"User">; }>;
    contextEvents: Array<FormStateCollaborationActions>;
}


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
    public readonly presence: IFormCollaboration["presence"];
    public readonly collaborators: IFormCollaboration["collaborators"];

    private _contextEvents: IFormCollaboration["contextEvents"];
    public get contextEvents(): IFormCollaboration["contextEvents"] {
        return this._contextEvents;
    }


    constructor(values: IFormCollaboration, schema: FormCollaborationSchema) {
        super(values, schema);

        this.form = values.form;
        this.initialContent = values.initialContent;
        this.collaborationId = values.collaborationId;
        this.presence = values.presence ? values.presence : [];
        this.collaborators = values.collaborators ? values.collaborators : [];
        this._contextEvents = values.contextEvents ? values.contextEvents : [];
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

}