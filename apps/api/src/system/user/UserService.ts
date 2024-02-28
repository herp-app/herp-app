import MongoAdapter from '../../adapters/MongoAdapter';
import ContentSchema from '../content/ContentSchema';
import ContentService from '../content/ContentService';
import { IValues } from '../fields/BaseCollection';
import { ValidationMode } from '../schemas/ISchema';
import FilterService from '../filters/FilterService';
import HerpId from '../utils/idProvider/IdProvider';
import Role, { IRole } from './Role';
import User, { IUser } from './User';

const userCollectionName = 'system__users';
const rolesCollectionName = 'system__roles';

/**
 * Service singleton to work with content
 *
 * @class ContentService
 */
class UserService {
    private static instance: UserService;

    private _userSchema: ContentSchema;
    private _roleSchema: ContentSchema;

    /**
     * Creates an instance of ContentService.
     * @memberof ContentService
     */
    private constructor() {
        // creates Content instances from all available entities
        const contents: Array<ContentSchema> = ContentService.getInstance().getContentSchemas();
        this._userSchema = contents.find((item) => item.bundle.toString() === 'system' && item.entity === 'users');
        this._roleSchema = contents.find((item) => item.bundle.toString() === 'system' && item.entity === 'roles');
    }

    public static getInstance(): UserService {
        if (!UserService.instance) {
            UserService.instance = new UserService();
        }

        return UserService.instance;
    }

    async getUserById(id: string): Promise<User> {
        // User fetched from mongodb
        const mongoDbResult: IValues = await MongoAdapter.getInstance().findDocumentById(userCollectionName, id);

        const user = this._userSchema.build(mongoDbResult, undefined, { validationMode: ValidationMode.saveLoad });
        const userData = user.values as IUser;

        return new User(userData, this._userSchema);
    }

    async getUserByEmail(email: string): Promise<User> {
        // User fetched from mongodb
        const filter = FilterService.getInstance().getFilterSchema(this._userSchema).build({email: {$eq: email}});
        const mongoDbResults: Array<IValues> = await MongoAdapter.getInstance().findDocuments(userCollectionName, this._userSchema, { filter });

        if (mongoDbResults.length !== 1) {
            throw new Error('No user available');
        }

        const user = this._userSchema.build(mongoDbResults[0], undefined, { validationMode: ValidationMode.saveLoad });
        const userData = user.values as IUser;

        return new User(userData, this._userSchema);
    }

    async getRoleById(id: string): Promise<Role> {
        const mongoDbResult: IValues = await MongoAdapter.getInstance().findDocumentById(rolesCollectionName, id);

        const role = this._roleSchema.build(mongoDbResult);
        const roleData = role.values as IRole;

        return new Role(roleData, this._roleSchema);
    }

    getRoleByData(data: IValues): Role {
        const role = this._roleSchema.build(data);
        const roleData = role.values as IRole;
        return new Role(roleData, this._roleSchema);
    }

    /**
     * Creates a new User
     *
     * @param {IUser} data
     * @return {*}
     * @memberof UserService
     */
    public async createUser(data: IUser, options: {creatorUserId?: string, permissions?: IRole["permissions"]} = {}) {
        const { creatorUserId, permissions } = options;

        const userRole = await this.createRole(
            {
                permissions: [
                    { 
                        label: "Menu",
                        schema: "Menu",
                        actions: ["read"],
                        type: "allow",
                    },
                    ...permissions ? permissions : [],
                ],
                title: data.username,
                type: "user",
            }, 
            creatorUserId ? creatorUserId : data.createdBy.toString(),
        );

        const date = new Date();
        const newUser = this._userSchema.build({
            ...data,
            roles: [
                userRole._hid.toString(),
                ...data.roles,
            ],
            ... creatorUserId ? {
                createdBy: creatorUserId.toString(),
                updatedBy: creatorUserId.toString(),
                createdAt: date,
                updatedAt: date,
            } : {

            },

        });
        return await ContentService.getInstance().create(newUser) as User;
    }

    /**
     * Creates a new Role
     *
     * @param {IRole} data
     * @param {string} userId
     * @return {*}
     * @memberof UserService
     */
    public async createRole(data: IRole, creatorUserId: string) {
        const date = new Date();
        const newRole = this._roleSchema.build({
            title: data.title,
            type: data.type,
            permissions: data.permissions,
            createdBy: creatorUserId,
            updatedBy: creatorUserId,
            createdAt: date,
            updatedAt: date,
        });
        return await ContentService.getInstance().create(newRole) as Role;
    }
}

// Singleton export
export default UserService;
