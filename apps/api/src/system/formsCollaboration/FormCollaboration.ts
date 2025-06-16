import SharedDocumentInstance from "../sharedDocument/SharedDocumentInstance";
import FormCollaborationDataSchema from "./FormCollaborationDataSchema";
import FormCollaborationUser from "./FormCollaborationUser";


export default class FormCollaboration extends SharedDocumentInstance<FormCollaborationUser> {

    constructor(name: string) {
        super(name, new FormCollaborationDataSchema(), FormCollaborationUser);
    }

}