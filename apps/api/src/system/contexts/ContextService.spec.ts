import { jest } from '@jest/globals';
import ContextDocument from "./ContextDocument.js";
import ContextService from "./ContextService.js";
import _ from 'lodash';
import TestSetup from "../../../test/TestSetup.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";

// @ts-ignore
const contextServiceInstance = ContextService.getInstance = jest.fn().mockImplementation(() => { return new ContextService(); });

describe("Context Service Tests", () => {

    const test = new TestSetup();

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
        const createdContext = contextService.createContext("testContext:create");

        expect(createdContext).toBeInstanceOf(ContextDocument);
        expect(createdContext.name).toBe("testContext:create");
    });

    it("should fetch a context", async () => {
        const contextService = ContextService.getInstance();
        const createdContext = contextService.createContext("testContext:fetch");
        createdContext.setInitialDocument({
            _hid: "testContext:fetch",
            owner: "Content__system__users.60225da27a5b7d4bff0bf776",
            root: false,
            data: { seed: { values: { _hid: "" }, schema: {} } },
        } as any);

        const contextList = contextService.getContexts();

        expect(contextList.data).toHaveLength(1);
        expect(contextList.data[0]).toEqual(createdContext);
    });

    it("should clear a context", async () => {
        const contextService = ContextService.getInstance();
        const createdContext = contextService.createContext("testContext:clear");
        const contextList1Length = contextService.getContexts().length;

        contextService.clearContext(createdContext.name);
        const contextList2Length = contextService.getContexts().length;

        expect(contextList1Length).toEqual(1);
        expect(contextList2Length).toEqual(0);
    });

    it("should get a context by id", async () => {
        const contextService = ContextService.getInstance();
        const createdContext = contextService.createContext("testContext:byId");

        const fetchedContext = contextService.getContextById(createdContext.name);

        expect(fetchedContext).toEqual(createdContext);
    });

});
