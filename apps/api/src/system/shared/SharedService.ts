import SchemaBase from "../schemas/SchemaBase";
import BaseCollectionShared, { BaseCollectionSharedCallbacks } from "./BaseCollectionShared";

/**
 * Service singleton to work with shared documents with Yjs as synchronization tool
 *
 * @class SharedService
 */
class SharedService {
    private static instance: SharedService;
    private readonly _documents: Map<string, BaseCollectionShared>;

    public static getInstance(): SharedService {
        if (!SharedService.instance) {
            SharedService.instance = new SharedService();
        }

        return SharedService.instance;
    }

    constructor() {
        this._documents = new Map();
    }

   
    /**
     * Creates or load a document
     */
    public getDocument(name: string, schema: SchemaBase): BaseCollectionShared {
        // Create shared document from service
        const doc = this._documents.get(name) ?? (new BaseCollectionShared(name, schema));
        if (!this._documents.has(name)) {
            this._documents.set(name, doc)
        }

        return doc;
    }

    public destroy(name: string) {
        const doc = this._documents.get(name);
        if (doc) {
            this._documents.delete(name);
        }
    }
}

// Singleton export
export default SharedService;