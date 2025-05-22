import BaseCollection, { IValues } from "../fields/BaseCollection";
import ReferenceValue from "../fields/fields/ReferenceValue";
import { FormStateCollaborationActions } from "herp-types";
import FormCollaboration2Schema from "./FormCollaboration2Schema";


export interface IFormCollaboration2 extends IValues {
    type: "formCollaboration";
    collaborationId: string;
    form: ReferenceValue<"Form">;
    initialContent?: IValues;
    presence: Array<{ user: ReferenceValue<"User">; lastSeen: Date }>;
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


    constructor(values: IFormCollaboration2, schema: FormCollaboration2Schema) {
        super(values, schema);

      
    }

}