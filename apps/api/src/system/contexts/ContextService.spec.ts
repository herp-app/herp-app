import Context, { IContext } from "./Context.js";
import ContextService from "./ContextService.js";
import * as _ from 'lodash';
import TestSetup from "../../../test/TestSetup.js";
import ReferenceValue from "../fields/fields/ReferenceValue.js";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import FilterService from "../filters/FilterService.js";
import ContextSchema from "./ContextSchema.js";
import ContentGenerator from "../../../test/ContentGenerator.js";
import { createContext } from "vm";

// @ts-ignore 
const contextServiceInstance = ContextService.getInstance = jest.fn().mockImplementation(() => { return new ContextService(); });

describe("Context Service Tests", () => {

    const test = new TestSetup();

    const contexts: Array<IContext> = [
        ContentGenerator.contexts.empty(),
        ContentGenerator.contexts.empty(),
    ];


    beforeAll(async () => {
        await test.beforeAll();
        test.spy(SystemConfigurationService.getInstance() , "getConfigurationsByType");
    });

    beforeEach(() => {
        test.beforeEach();
    });

    afterEach(() => {
        test.afterEach();
    });

    afterAll(async () => {
        contextServiceInstance.mockRestore();
        test.afterAll();
    });

    it('smoke test', () => {
        expect(ContextService.getInstance()).toBeInstanceOf(ContextService);
    });

    it("should create a context", async () => {
        const contextService = ContextService.getInstance();
        const createdContext = await contextService.createContext(ContentGenerator.contexts.empty());

        expect(createdContext).toBeInstanceOf(Context);
        expect(createdContext.owner.toString()).toEqual(contexts[0].owner.toString());
    });

    it("should fetch a context", async () => {
        const contextService = ContextService.getInstance();
        const createdContext = await contextService.createContext(ContentGenerator.contexts.empty());
        const contextList = await contextService.getContexts();

        expect(contextList.data).toHaveLength(1);
        expect(contextList.data[0]).toEqual(createdContext);
    });

    it("should clear a context", async () => {
        const contextService = ContextService.getInstance();
        const createdContext = await contextService.createContext(ContentGenerator.contexts.empty());
        const contextList1 = await contextService.getContexts();
        const contextList1Length = contextList1.length;
        
        await contextService.clearContext(createdContext._hid.toString());
        const contextList2 = await contextService.getContexts();
        const contextList2Length = contextList2.length;

        expect(contextList1Length).toEqual(1);
        expect(contextList2Length).toEqual(0);
    });

    it("should get a context by id", async () => {
        const contextService = ContextService.getInstance();
        const createdContext = await contextService.createContext(ContentGenerator.contexts.empty());
        
        const fetchedContext = contextService.getContextById(createdContext._hid.toString());

        expect(fetchedContext).toEqual(createdContext);
    });

    it("should update a context", async () => {
        const contextService = ContextService.getInstance();
        const createdContext = await contextService.createContext(ContentGenerator.contexts.empty());
        
        const updatedContext = await contextService.updateContext(createdContext._hid.toString(), {
            ...createdContext.getValuesSave(),
            data: {
                someKey: {
                    values: {
                        _hid: "",
                        name: "Hello World",
                    },
                    schema: {},
                }
            }
        });

        expect(updatedContext.data).toHaveProperty("someKey");
    });
    
});