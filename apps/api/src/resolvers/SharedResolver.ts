import PermissionService from "../system/permissions/PermissionService";
import SchemaBase from "../system/schemas/SchemaBase";
import BaseCollectionShared from "../system/shared/BaseCollectionShared";
import User from "../system/user/User";
import SharedBaseCollectionResolved from "./SharedBaseCollectionResolved";


const permissionRead = PermissionService.getInstance().createPermission({
    label: "Read Shares",
    type: "allow",
    schema: `Share`,
    actions: ["read"]
});


/**
 * Resolver singleton to manage the permission for accessing nodes types
 *
 * @class ShareResolver
 */
class SharedResolver {
    private static instance: SharedResolver;
    private _documents: Map<string, SharedBaseCollectionResolved>;

    /**
     * Creates an instance of ShareResolver.
     * @memberof ShareResolver
     */
    private constructor() {
        const permissionService = PermissionService.getInstance();
        permissionService.register(permissionRead);

        this._documents = new Map();
    }

    public static getInstance(): SharedResolver {
        if (!SharedResolver.instance) {
            SharedResolver.instance = new SharedResolver();
        }

        return SharedResolver.instance;
    }


    public getDocument(name: string, schema: SchemaBase, user: User): BaseCollectionShared {
        // Create shared document from service
        const doc = this._documents.get(name) ?? (new SharedBaseCollectionResolved(name, schema));
        if (!this._documents.has(name)) {
            this._documents.set(name, doc)
        }
        
        return doc.getDocument(user);
    }

    public destroyDocument(name: string) {
        this._documents.get(name).destroy();
        this._documents.delete(name);
    }



    
} 

export default SharedResolver;