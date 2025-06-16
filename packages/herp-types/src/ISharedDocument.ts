import { IValues } from "./general";
import { IUser } from "./IUser";

// Shared Types
export interface IPatchClient {
    fromVersion: number;
    toVersion: number;
    operations: any[]; // JSON Patch operations
}

export interface IPatchServer {
    fromVersion: number;
    toVersion: number;
    operations: any[]; // JSON Patch operations
    integrityCheck: string;
}

export interface ISyncDocumentServer {
    version: number;
    document: IValues;
}

export interface ISyncDocumentPresent {
    user: IUser;
    lastSeen: Date;
}