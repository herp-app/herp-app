import type { IValues } from "../fields/BaseCollection.js";
import type { FormFieldStates, IPresentUser } from "herp-types";
import BaseCollection from "../fields/BaseCollection.js";
import FormCollaborationDataSchema from "./FormCollaborationDataSchema.js";


export interface IFormCollaborationData extends IValues {
    initialContent?: IValues;
    collaborators: Array<{ user: IPresentUser; lastSeen: Date; }>;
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