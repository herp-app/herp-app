import BaseCollection, { IValues } from "../fields/BaseCollection";
import { FormFieldStates } from "herp-types";
import FormCollaborationDataSchema from "./FormCollaborationDataSchema";
import { IUser } from "../user/User";


export interface IFormCollaborationData extends IValues {
    initialContent?: IValues;
    collaborators: Array<{ user: IUser; lastSeen: Date; }>;
    renderedFields: FormFieldStates;
}

/**
 * An entity that contains data and the schema
 *
 * @export
 * @class Form
 * @extends {BaseCollection}
 */
export default class FormCollaborationData extends BaseCollection {

    constructor(values: IFormCollaborationData, schema: FormCollaborationDataSchema) {
        super(values, schema);

        
    }

}