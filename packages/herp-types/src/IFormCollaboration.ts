import { IPatchClient, IPatchServer } from "./ISharedDocument.js";
import { ISyncDocumentPresent } from "./ISharedDocument.js";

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