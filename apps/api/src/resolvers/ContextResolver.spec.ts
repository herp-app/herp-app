import ContextResolver from "./ContextResolver";
import TestSetup from "../../test/TestSetup";
import ContentGenerator from "../../test/ContentGenerator";
import ContextService from "../system/contexts/ContextService";
import Context from "../system/contexts/Context";
import { createContext } from "vm";

describe("Test ContextResolver", () => {

    const test = new TestSetup();

    let context;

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


        it("should create, get and clear context", async () => {
            const user = test.createUser(ContentGenerator.users.user([
                ContentGenerator.users.permission("Context", ["read"]),
            ]));
            const contextToClear = await ContextResolver.getInstance().createContext(ContentGenerator.contexts.empty(), user);

            const contextsList = (await ContextResolver.getInstance().getContexts({user})).data;
            await ContextResolver.getInstance().clearContext(contextToClear._hid.toString(), user);
            
            const contextsListAfterClear = (await ContextResolver.getInstance().getContexts({user})).data;
            
            expect(contextToClear).toBeDefined();
            expect(contextsList.length).toBe(1);
            expect(contextsListAfterClear.length).toBe(0);
        });
    
    
        it("should get no Contexts without permission", async () => {
            const user = test.createUser(ContentGenerator.users.user());
            const user2 = test.createUser(ContentGenerator.users.user());

            const contextToClear = await ContextResolver.getInstance().createContext(ContentGenerator.contexts.empty(), user2);
            const contextsList = await ContextResolver.getInstance().getContexts({user});

           expect(contextsList.data).toHaveLength(0);
           await ContextService.getInstance().clearContext(contextToClear._hid.toString());
        });
    });

    describe("update contexts", () => {

        it("should update a context", async () => {
            const user = test.createUser(ContentGenerator.users.user());
            const createdContext = await ContextResolver.getInstance().createContext(ContentGenerator.contexts.empty(), user);
            
            const updatedContext = await ContextResolver.getInstance().updateContext(
                createdContext._hid.toString(), 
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
        });

        it("should not update a others context", async () => {
            const user = test.createUser(ContentGenerator.users.user());
            const user2 = test.createUser(ContentGenerator.users.user());
            const createdContext = await ContextResolver.getInstance().createContext(ContentGenerator.contexts.empty(), user2);
            
            const updatedContext = await ContextResolver.getInstance().updateContext(
                createdContext._hid.toString(), 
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
    
            expect(updatedContext).toBeUndefined();
        });

        it("should call a function when updating", async () => {
            const listener1 = jest.fn();
            const listener2 = jest.fn();

            const user = test.createUser(ContentGenerator.users.user());
            const createdContext = await ContextResolver.getInstance().createContext(ContentGenerator.contexts.empty(), user);

            ContextResolver.getInstance().onUpdate(createdContext._hid.toString(), listener1);
            ContextResolver.getInstance().onUpdate(createdContext._hid.toString(), listener2);
            ContextResolver.getInstance().offUpdate(createdContext._hid.toString(), listener2);
            
            const updatedContext = await ContextResolver.getInstance().updateContext(
                createdContext._hid.toString(), 
                 {
                    someKey: {
                        values: {
                            _hid: "",
                            name: "Hello World",
                        },
                        schema: {},
                    }
                }, 
                user,
                "source"
            );
    
            expect(listener1).toHaveBeenCalled();
            expect(listener1.mock.calls[0][0]).toEqual(updatedContext);
            expect(listener1.mock.calls[0][1]).toEqual("source");
            expect(listener2).not.toHaveBeenCalled();

        });
    });

});