import { IPatchClient, IPatchServer } from "./ISharedDocument.js";
import { IUser } from "./IUser.js";

export type  FormCollaborationEventsClient = {
    "document-default": { document: any };
    "sync-1": string;
    "document-patch": IPatchClient;
    "presence-update": {user: IUser, lastSeen: Date}[];
};

export type  FormCollaborationEventsServer = {
    "presence-ping": {};
    "document-init": any;
    "document-patch": IPatchServer;
    "sync-2": { version: number; document: any };
};