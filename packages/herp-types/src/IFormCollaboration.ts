import type { IPatchClient, IPatchServer } from "./ISharedDocument.js";
import type { ISyncDocumentPresent } from "./ISharedDocument.js";
import type { IPresentUser } from "./IUser.js";

/**
 * A user who has edited a live form, as every participant sees them. The collaborators list is part
 * of the shared form document; an entry stays when its user leaves.
 */
export interface IFormCollaborator {
    user: IPresentUser;
    lastSeen?: Date;
}

export type  FormCollaborationEventsClient = {
    "document-default": { document: any };
    "sync-1": string;
    "document-patch": IPatchClient;
    "presence-update": ISyncDocumentPresent[];
};

export type  FormCollaborationEventsServer = {
    "presence-ping": {};
    "document-init": any;
    "document-patch": IPatchServer;
    "sync-2": { version: number; document: any };
};