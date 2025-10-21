import type { IValues } from "../fields/BaseCollection.js";
import type { FormFieldStates } from "herp-types";
import type { IUser } from "../user/User.js";
import BaseCollection from "../fields/BaseCollection.js";
import FormCollaborationDataSchema from "./FormCollaborationDataSchema.js";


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