import TestSetup from "../../../../../test/TestSetup.js";
import ReferenceValue from "../../../fields/fields/ReferenceValue.js";
import Job from "../../../workflowsExecution/job/Job.js";
import NodeConfigurationSchema from "../nodeConfiguration/NodeConfigurationSchema.js";
import NodeType from "./NodeType.js";
import NodeTypeMetaSchema from "./NodeTypeMetaSchema.js";
import NodeTypeService from "./NodeTypeService.js";
import { getAllNodeTypeMeta , createNodeType } from "./types.js";

jest.mock("./types", () => ({
    default: jest.fn().mockImplementation(() => {
      return {
        getAllNodeTypeMeta: jest.fn(),
        createNodeType: jest.fn(),
      };
    }),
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

jest.mock('../../../workflowsExecution/job/Job', () => {
    return {
        default: jest.fn().mockImplementation(() => {
            return {
                logError: jest.fn(),
                log: jest.fn(),
            };
        })
    };
});

// @ts-ignore 
// NodeTypeService.getInstance = jest.fn().mockImplementation(() => { return new NodeTypeService(); });


describe("Tests NodeTypeService", () => {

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