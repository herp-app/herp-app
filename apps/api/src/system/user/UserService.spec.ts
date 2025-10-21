
import ContentGenerator from "../../../test/ContentGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import ContentService from "../content/ContentService.js";
import ReferenceValue from "../fields/fields/ReferenceValue.js";
import HerpId from "../utils/idProvider/IdProvider.js";
import { IRole } from "./Role.js";
import { IUser } from "./User.js";
import UserService from "./UserService.js";

describe("User Service Tests", () => {

    const test = new TestSetup();

    const systemFieldsValues = {
        createdBy: "Content__system__users.60225da27a5b7d4bff0bf776",
        updatedBy: "Content__system__users.60225da27a5b7d4bff0bf776",
        createdAt: new Date(),
        updatedAt: new Date(),
    };

    beforeAll(async () => {
        await test.beforeAll();
    });

    beforeEach(async () => {
        await test.beforeEach();

        // @ts-ignore
        const userService = new UserService();
        UserService.getInstance = jest.fn().mockImplementation(() => { return userService; });
    });

    afterEach(async () => {
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });


    it("should fetch a user", async () => {
        test.mocks.MongoAdapter.findDocumentById.mockReturnValue(Promise.resolve({
            email: "me@example.com",
            password: "$2a$08$VvBZAsxInbLN48fWVIvBh.Of0CGtqKaGTHcgICj.LAp01xpbN7NkO",
            language: "en",
            roles: [ "Content.5e46457051e6aab371ec6667"] ,
            ...systemFieldsValues,
        }));

        const user = await UserService.getInstance().getUserById( "Content.5e46457051e6aab371ec6667");

        expect(test.mocks.MongoAdapter.findDocumentById).toHaveBeenCalledTimes(1);
        expect(user.email).toEqual("me@example.com");
        expect(user.password).toEqual("$2a$08$VvBZAsxInbLN48fWVIvBh.Of0CGtqKaGTHcgICj.LAp01xpbN7NkO");
    });


    it("should fetch a role", async () => {
        test.mocks.MongoAdapter.findDocumentById.mockReturnValue(Promise.resolve({
            title: "Admin",
            type: "system",
            permissions: [
                ContentGenerator.users.permission("Content", ["all"])
            ],
            ...systemFieldsValues,
        }));

        const role = await UserService.getInstance().getRoleById( "Content.5e46457051e6aab371ec6667");

        expect(test.mocks.MongoAdapter.findDocumentById).toHaveBeenCalledTimes(1);
        expect(role.title).toEqual("Admin");
        expect(role.type).toEqual("system");
    });


    it("should fetch a user by E-Mail", async () => {
        
        test.mocks.MongoAdapter.findDocuments.mockReturnValue(Promise.resolve([{
            email: "me@example.com",
            password: "$2a$08$VvBZAsxInbLN48fWVIvBh.Of0CGtqKaGTHcgICj.LAp01xpbN7NkO",
            language: "en",
            roles: [ "Content.5e46457051e6aab371ec6667"] ,
            ...systemFieldsValues,
        }]));

        const returnedUser = await UserService.getInstance().getUserByEmail("me@example.com");

        expect(test.mocks.MongoAdapter.findDocuments).toHaveBeenCalledTimes(1);
        expect(returnedUser.email).toEqual("me@example.com");
        expect(returnedUser.language).toEqual("en");
    });

    it('should create a new role', async () => {
        test.spy(ContentService.getInstance(), "create");

        const userId = new HerpId('Content__system__users');

        const roleData: IRole = {
            title: 'Admin',
            permissions: [ContentGenerator.users.permission("Bundle", ["all"]), ],
            type: 'user',
        };
        await UserService.getInstance().createRole(roleData, userId.toString());

        expect(test.mocks.ContentService.create).toHaveBeenCalledWith(expect.objectContaining({
            entity: "roles",
            values: expect.objectContaining({
                title: "Admin",
                type: "user",
            }),
        }));
        expect(test.mocks.ContentService.create.mock.calls[0][0].values.permissions).toHaveLength(1);
    });

    it('should create a new user and a user role', async () => {
        test.spy(ContentService.getInstance(), "create");
        test.spy(UserService.getInstance(), "createRole");

        const userData: IUser = ContentGenerator.users.user();
        await UserService.getInstance().createUser(userData, { creatorUserId: userData['_hid'].toString()});

        expect(test.mocks.ContentService.create).toHaveBeenCalledWith(expect.objectContaining({
            entity: 'users',
            values: expect.objectContaining({
                email: userData.email,
                language: 'en',
            })
        }));


        expect(test.mocks.ContentService.create.mock.calls[0][0].entity).toBe("roles");
        expect(test.mocks.ContentService.create.mock.calls[1][0].entity).toBe("users");
        expect(test.mocks.ContentService.create.mock.calls[1][0].values.roles).toHaveLength(2);
        expect(test.mocks.ContentService.create.mock.calls[1][0].values.roles[1].toString()).toEqual(userData.roles[0].toString());
        expect(test.mocks.UserService.createRole).toHaveBeenCalled();
        expect(test.mocks.UserService.createRole.mock.calls[0][0].title).toEqual(userData.username);
    });


    it('should create a new user with no given id', async () => {
        test.spy(ContentService.getInstance(), "create");
        test.spy(UserService.getInstance(), "createRole");

        const userData: IUser = ContentGenerator.users.user();
        const user = await UserService.getInstance().createUser(userData);

        expect(user.values.createdBy.toString()).toBe(userData.createdBy);
        expect(user.values.updatedBy.toString()).toBe(userData.updatedBy);
    });


    it('should create a new user with a given id', async () => {
        test.spy(ContentService.getInstance(), "create");
        test.spy(UserService.getInstance(), "createRole");

        const userData: IUser = ContentGenerator.users.user();
        const creatorId = new HerpId('Content__system__users');
        const user = await UserService.getInstance().createUser(userData, { creatorUserId: creatorId.toString() });
        expect(user.values.createdBy.toString()).toBe(creatorId.toString());
        expect(user.values.updatedBy.toString()).toBe(creatorId.toString());
    });


    
});