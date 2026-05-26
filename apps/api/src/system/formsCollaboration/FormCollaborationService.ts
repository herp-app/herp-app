import type HerpId from "../utils/idProvider/IdProvider.js";
import FormCollaboration from "./FormCollaboration.js";

class FormCollaborationService {
    
    private static instance: FormCollaborationService;
    private _collaborations: Map<string, FormCollaboration>;

    private constructor() {
        this._collaborations  = new Map();
    }

    public static getInstance(): FormCollaborationService {
        if (!FormCollaborationService.instance) {
            FormCollaborationService.instance = new FormCollaborationService();
        }
        return FormCollaborationService.instance;
    }

    public getCollaborations(): FormCollaboration[] {
        return Array.from(this._collaborations).map(c => c[1]);
    }

    public getCollaboration(roomName: string): FormCollaboration {
        if (this._collaborations.has(roomName)) {
            return this._collaborations.get(roomName);
        }
    }

    public createCollaboration(roomName: string, bundleId: HerpId, entityId: HerpId): FormCollaboration {
        const newRoom = new FormCollaboration(roomName, bundleId, entityId);

        this._collaborations.set(roomName, newRoom);

        const onDelete = (room: FormCollaboration) => {
            if (this._collaborations.has(room.name)) {
                this._collaborations.delete(room.name);
            }
        }
        newRoom.onDelete(onDelete);
        return newRoom;
    }

}

export default FormCollaborationService;