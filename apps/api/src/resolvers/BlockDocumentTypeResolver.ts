import type { IListFilter, IListResponse, IListSort } from "../system/utils/query/IQuery.js";
import type { IBlockDocumentType } from "../system/blocks/BlockDocumentType.js";
import type BlockDocumentType from "../system/blocks/BlockDocumentType.js";
import type User from "../system/user/User.js";
import PermissionService from "../system/permissions/PermissionService.js";
import BlockDocumentTypeService from "../system/blocks/BlockDocumentTypeService.js";

/**
 * @file Resolver of the document type registry of the block system: lists and reads the document
 * types of the installed apps behind the read right on BlockDocumentType. There is nothing to
 * write: a document type comes with the registration of its app.
 */

/**
 * Read the document types and their block descriptors. A registered right, seeded on no role: an
 * administrator holds it through the administrator grant and hands it out by hand, for example to
 * a role that designs templates. An app that needs it asks for it in its manifest.
 */
const permissionRead = PermissionService.getInstance().createPermission({
    label: "Read a BlockDocumentType",
    type: "allow",
    schema: "BlockDocumentType",
    actions: ["read"],
});

class BlockDocumentTypeResolver {
    private static instance: BlockDocumentTypeResolver;

    private constructor() {
        PermissionService.getInstance().register(permissionRead);
    }

    public static getInstance(): BlockDocumentTypeResolver {
        if (!BlockDocumentTypeResolver.instance) {
            BlockDocumentTypeResolver.instance = new BlockDocumentTypeResolver();
        }

        return BlockDocumentTypeResolver.instance;
    }

    /** The document types of the installed apps, for a user with the read right. */
    public async getDocumentTypes(args: {
        user: User;
        filter?: IListFilter;
        limit?: number;
        skip?: number;
        sort?: IListSort;
    }): Promise<IListResponse<Partial<IBlockDocumentType>>> {
        const { user, filter, limit, skip, sort } = args;
        const roles = await user.getRoles();
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const documentTypes = BlockDocumentTypeService.getInstance().getDocumentTypes({ filter, limit, skip, sort });

        return {
            data: permissionReadChecker.applyPermissionOnContents<IBlockDocumentType, BlockDocumentType>(documentTypes.data),
            length: documentTypes.length,
        };
    }

    /** One document type by its hid, for a user with the read right. Undefined when no installed app registered it. */
    public async getDocumentTypeById(id: string, user: User): Promise<Partial<IBlockDocumentType> | undefined> {
        const roles = await user.getRoles();
        const permissionReadChecker = PermissionService.getInstance().checkPermission(permissionRead, roles);

        const documentType = BlockDocumentTypeService.getInstance().getDocumentTypeById(id);
        if (!documentType) {
            return undefined;
        }
        return permissionReadChecker.applyPermissionOnContent<IBlockDocumentType, BlockDocumentType>(documentType);
    }
}

export default BlockDocumentTypeResolver;
