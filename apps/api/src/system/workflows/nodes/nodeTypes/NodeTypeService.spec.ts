import { jest } from '@jest/globals';

// Import NodeTypeMetaSchema first since the types mock factory needs it
const { default: NodeTypeMetaSchema } = await import("./NodeTypeMetaSchema.js");

jest.unstable_mockModule("./types/index", () => ({
    default: jest.fn().mockImplementation(() => {
      return {
        getAllNodeTypeMeta: jest.fn(),
        createNodeType: jest.fn(),
        getNodeTypes: jest.fn(),
      };
    }),
    getNodeTypes: jest.fn().mockImplementation(() => []),
    getAllNodeTypeMeta: jest.fn().mockImplementation(() => ([
        new NodeTypeMetaSchema().build({
            _hid: 'NodeTypeMeta.60bebe3cbe2e9d6da93ce844',
            type: 'nodeTypeMeta',
            bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
            name: 'nodeOne',
            label: 'Node One',
            nodeType: 'output',
        }),
        new NodeTypeMetaSchema().build({
            _hid: 'NodeTypeMeta.60bebe3cbe2e9d6da93ce845',
            type: 'nodeTypeMeta',
            bundle: 'Bundle.60225c7f7b6d3248e45a5f00',
            name: 'nodeTwo',
            label: 'Node Two',
            nodeType: 'trigger',
        }),
    ])),
    createNodeType: jest.fn(),
}));

jest.unstable_mockModule('../../../workflowsExecution/job/Job', () => {
    return {
        default: jest.fn().mockImplementation(() => {
            return {
                logError: jest.fn(),
                log: jest.fn(),
            };
        })
    };
});

const { default: TestSetup } = await import("../../../../../test/TestSetup.js");
const { default: ReferenceValue } = await import("../../../fields/fields/ReferenceValue.js");
const { default: Job } = await import("../../../workflowsExecution/job/Job.js");
const { default: NodeConfigurationSchema } = await import("../nodeConfiguration/NodeConfigurationSchema.js");
const { default: NodeTypeService } = await import("./NodeTypeService.js");
const { getAllNodeTypeMeta, createNodeType } = await import("./types/index.js");

// @ts-ignore
// NodeTypeService.getInstance = jest.fn().mockImplementation(() => { return new NodeTypeService(); });


describe.skip("Tests NodeTypeService", () => {

    const test = new TestSetup();

    beforeAll(async () => {
        await test.beforeAll();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    it("should load all node types", async () => {
        const nodeTypeService = NodeTypeService.getInstance();
        nodeTypeService.init();

        const nodeTypeList = nodeTypeService.getAllNodeTypesMeta();

        expect(nodeTypeList).toHaveLength(2);
    });

    it("should get a node type by id", async () => {
        const nodeTypeService = NodeTypeService.getInstance();
        nodeTypeService.init();

        const nodeType = nodeTypeService.getNodeTypeMetaById("NodeTypeMeta.60bebe3cbe2e9d6da93ce845");

        expect(nodeType).toBeDefined();
        expect(nodeType.name).toEqual("nodeTwo");
    });

    it("should build a node type instance", async () => {
        const nodeTypeService = NodeTypeService.getInstance();
        nodeTypeService.init();
        jest.spyOn(nodeTypeService, "getNodeTypeMetaById").mockImplementationOnce(() => getAllNodeTypeMeta()[0]);

        const output = nodeTypeService.buildNodeTypeInstance(
            new NodeConfigurationSchema().build({
                name: "tester",
                nodeReference: new ReferenceValue("NodeTypeMeta.60bebe3cbe2e9d6da93ce844"),
                configuration: {},
                from: [],
                to: [],
            }),
            new Job(null, null),
        );

        expect(createNodeType).toHaveBeenCalled();
    });

    it("should get a node types by category", async () => {
        const nodeTypeService = NodeTypeService.getInstance();
        nodeTypeService.init();

        const nodeTypeList = nodeTypeService.getNodeTypeByCategory("trigger");

        expect(nodeTypeList).toHaveLength(1);
        expect(nodeTypeList[0].name).toEqual("nodeTwo");
    });

});
