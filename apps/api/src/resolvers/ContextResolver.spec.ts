import { jest } from '@jest/globals';
import ContextResolver from "./ContextResolver.js";
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import ContextService from "../system/contexts/ContextService.js";

describe("Test ContextResolver", () => {

    const test = new TestSetup();

    beforeAll(async () => {
        await test.beforeAll();
    });
    beforeEach(async () => {
        await test.beforeEach();
    });
    afterEach(async () => {
        await test.afterEach();
    });
    afterAll(async () => {
        await test.afterAll();
    });


    it('smoke test', () => {
        expect(ContextResolver.getInstance()).toBeInstanceOf(ContextResolver);
    });

    describe("getContexts", () => {

        it("should create, get and clear context", () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Context", ["read"]),
            ]));
            const contextName = `testContext:${user._hid.toString()}`;
            const contextDoc = ContextResolver.getInstance().createContext(contextName);

            // Set initial document with owner so getContexts can filter by user
            contextDoc.setInitialDocument({
                _hid: contextName,
                owner: user._hid.toString(),
                root: false,
                data: { seed: { values: { _hid: "" }, schema: {} } },
            } as any);

            const contextsList = ContextResolver.getInstance().getContexts({user}).data;
            ContextResolver.getInstance().clearContext(contextName, user);
            const contextsListAfterClear = ContextResolver.getInstance().getContexts({user}).data;

            expect(contextDoc).toBeDefined();
            expect(contextsList.length).toBe(1);
            expect(contextsListAfterClear.length).toBe(0);
        });


        it("should get no Contexts without permission", () => {
            const user = test.createUser(ContentGenerator.users.user());
            const user2 = test.createUser(ContentGenerator.users.user());

            const contextName = `testNoPermission:${user2._hid.toString()}`;
            const contextDoc = ContextResolver.getInstance().createContext(contextName);

            // Set initial document owned by user2
            contextDoc.setInitialDocument({
                _hid: contextName,
                owner: user2._hid.toString(),
                root: false,
                data: { seed: { values: { _hid: "" }, schema: {} } },
            } as any);

            // user (not user2) should see no contexts
            const contextsList = ContextResolver.getInstance().getContexts({user});

            expect(contextsList.data).toHaveLength(0);
            ContextService.getInstance().clearContext(contextName);
        });
    });

    describe("update contexts", () => {

        it("should update a context", () => {
            const user = test.createUser(ContentGenerator.users.user());
            const contextName = `testUpdate:${user._hid.toString()}`;
            const contextDoc = ContextResolver.getInstance().createContext(contextName);

            contextDoc.setInitialDocument({
                _hid: contextName,
                owner: user._hid.toString(),
                root: false,
                data: { seed: { values: { _hid: "" }, schema: {} } },
            } as any);

            const updatedContext = ContextResolver.getInstance().updateContext(
                contextName,
                {
                    someKey: {
                        values: {
                            _hid: "",
                            name: "Hello World",
                        },
                        schema: {},
                    }
                },
                user
            );

            expect(updatedContext.data).toHaveProperty("someKey");

            ContextService.getInstance().clearContext(contextName);
        });

        it("should throw when context does not exist", () => {
            const user = test.createUser(ContentGenerator.users.user());

            expect(() => {
                ContextResolver.getInstance().updateContext(
                    "nonExistentContext",
                    {
                        someKey: {
                            values: { _hid: "", name: "test" },
                            schema: {},
                        }
                    },
                    user
                );
            }).toThrow("Context not found");
        });
    });

});
