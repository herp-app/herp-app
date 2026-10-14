import { IEventLog, IListResponse } from "herp-types";
import HerpConnect from "./HerpConnect.js";
import FormCollaboration from "./sdk/FormCollaboration.js";

export default class HerpFormCollaboration {

    private _collaborationStore: {[key: string]: FormCollaboration} = {};


    constructor(private _connector: HerpConnect) {

    }

    public join<F = unknown>(collaborationId: string): FormCollaboration<F> {
        if (this._collaborationStore[collaborationId]) {
            return this._collaborationStore[collaborationId] as FormCollaboration<F>;
        }

        const newCollaboration = new FormCollaboration<F>(collaborationId, this._connector);
        newCollaboration.onLeave(() => {
            this._collaborationStore[collaborationId] = null;
            delete this._collaborationStore[collaborationId];
        });

        this._collaborationStore[collaborationId] = newCollaboration;
        return newCollaboration;
    }

    public joinOnOpen<F = unknown>(callback: (collaboration: FormCollaboration<F>) => void, namespace: string = "") {
        const collaborationOpenListener = this._connector.websocket.connect("/events/formCollaboration" + namespace);

        collaborationOpenListener.on("log", (data: IEventLog) => {
            if (data.payload?.data && data.action === "create") {
                const formCollaboration = this.join<F>(data.payload.data.toString());
                callback(formCollaboration);
            }
        });
    }

    public async joinExisting<F = unknown>(callback: (collaboration: FormCollaboration<F>) => void, namespace: string, ) {
        const openCollaborations = await this._connector.rest.get<IListResponse<string>>("/formsCollaboration" + namespace);
        for (const collaborationId of openCollaborations.data.data) {
            const collaboration = this.join<F>(collaborationId);
            callback(collaboration);
        }
    }
}