import type HerpId from "../utils/idProvider/IdProvider.js";
import FormCollaboration from "./FormCollaboration.js";

class FormCollaborationService {
    
    private static instance: FormCollaborationService;
    private _collaborations: Map<string, FormCollaboration>;
    /**
     * Rooms of one participant each, keyed by owner and room id (see
     * `getOrCreatePrivateCollaboration`). Held apart from the shared rooms, so they are never
     * listed and never handed to another joiner.
     */
    private _privateCollaborations: Map<string, FormCollaboration>;

    private constructor() {
        this._collaborations  = new Map();
        this._privateCollaborations = new Map();
    }

    public static getInstance(): FormCollaborationService {
        if (!FormCollaborationService.instance) {
            FormCollaborationService.instance = new FormCollaborationService();
        }
        return FormCollaborationService.instance;
    }

    /** The shared rooms. */
    public getCollaborations(): FormCollaboration[] {
        return Array.from(this._collaborations).map(c => c[1]);
    }

    /** The shared room of a room id, if one is open. */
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
        };
        newRoom.onDelete(onDelete);
        return newRoom;
    }

    /**
     * The room of one participant alone under a room id: their own tabs share it, nobody else joins
     * it (FormCollaborationResolver decides who works in such a room). The room leaves the store when
     * it is deleted — by the namespace when the last socket of the room id goes, or by its own idle
     * sweep — and the next call opens a fresh one.
     */
    public getOrCreatePrivateCollaboration(roomName: string, ownerHid: string, bundleId: HerpId, entityId: HerpId): FormCollaboration {
        const key = `${ownerHid}\n${roomName}`;
        const existing = this._privateCollaborations.get(key);
        if (existing) {
            return existing;
        }
        const room = new FormCollaboration(roomName, bundleId, entityId);
        this._privateCollaborations.set(key, room);
        room.onDelete(() => {
            if (this._privateCollaborations.get(key) === room) {
                this._privateCollaborations.delete(key);
            }
        });
        return room;
    }

}

export default FormCollaborationService;