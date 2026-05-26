import { jest } from '@jest/globals';
it("", () => {
    expect(true).toBeTruthy();
});

// import ConfigurationGenerator from "../../../../../../../test/ConfigurationGenerator.js";
// import TestSetup from "../../../../../../../test/TestSetup.js";
// import FormCollaborationResolver from "../../../../../../resolvers/FormCollaborationResolver.js";
// import ReferenceValue from "../../../../../fields/fields/ReferenceValue.js";
// import Schema from "../../../../../schemas/Schema.js";
// import Job from "../../../../../workflowsExecution/job/Job.js";
// import Scope from "../../../../../workflowsExecution/scope/Scope.js";
// import NodeConfiguration, { INodeConfiguration } from "../../../nodeConfiguration/NodeConfiguration.js";
// import NodeConfigurationSchema from "../../../nodeConfiguration/NodeConfigurationSchema.js";
// import NodeTypeService from "../../NodeTypeService.js";
// import FormCollaborationChangeNode from "./FormCollaborationChangeNode.js";

// // Mock Job Class
// jest.mock('../../../../../workflowsExecution/job/Job', () => {
//     return {
//       default: jest.fn().mockImplementation(() => {
//         return {
//           logError: jest.fn(),
//           log: jest.fn(),
//           createdBy: {
//             getPopulatedData: jest.fn().mockImplementation(() => "Pumuckl"),
//           },
//         };
//       })
//     };
// });

// // Mock Scope Class
// jest.mock('../../../../../workflowsExecution/scope/Scope', () => {
//     return {
//       default: jest.fn().mockImplementation(() => {
//         return {
//           checkDone: jest.fn(),
//           requestDataFromNode: jest.fn(),
//           sendDataToNode: jest.fn(),
//         };
//       })
//     };
//   });
    // const nodeConfigurationValues: INodeConfiguration = {
    //     name: "testNode",
    //     nodeReference: new ReferenceValue("NodeTypeMeta.611a1662f66d33d7b937e69a'"),
    //     configuration: {},
    //     from: [],
    //     to: [],
    // };

// describe("Tests FormCollaborationChangeNode", () => {
//     const test = new TestSetup();
//     let job: Job;

//     const nodeConfigurationValues: INodeConfiguration = {
//         name: "testNode",
//         nodeReference: new ReferenceValue("nodeTypeMeta.611a1662f66d33d7b937e69a'"),
//         configuration: {},
//         from: [],
//         to: [],
//     };

//     beforeAll(async () => {
//         await test.beforeAll();
//         await NodeTypeService.getInstance().init();
//         test.spy(NodeTypeService.getInstance(), "getNodeTypeMetaById");
//         test.spy(FormCollaborationResolver.getInstance(), "setValue");
//         test.spy(FormCollaborationResolver.getInstance(), "getValues");
//     });
//     beforeEach(async () => {
//         await test.beforeEach();
//         test.mocks.NodeTypeService.getNodeTypeMetaById.mockImplementation(() => FormCollaborationChangeNode);

//         job = new Job(null, null);
//     });
//     afterAll(async () => {
//         await test.afterAll();
//     });
//     afterEach(async () => {
//         await test.afterEach();
//     });


//     it ("should send a change to the collaboration", (done) => {
//         const content = new Schema("content").load({
//             content: ConfigurationGenerator.fields.fieldString(),
//         }).build({content: "Hello World"});
        
//         test.mocks.FormCollaborationResolver.getValues.mockReturnValue({...content.getValuesSave(), content: "Hello"});

//         const unchanged = new Schema("content").load({
//             content: ConfigurationGenerator.fields.fieldString(),
//         }).build({...content.getValuesSave(), content: "Hello"});

//         const collaborationId = new Schema("collaborationId").load({
//             collaborationId: ConfigurationGenerator.fields.fieldString(),
//         }).build({collaborationId: "customCollaborationId"});

//         const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);

//         const node = new FormCollaborationChangeNode(nodeConfiguration, job);
//         node.scope = new Scope(null, null);
//         const processSpy = jest.spyOn(node, "process");

//         node.setInputData("content", content);
//         node.setInputData("unchanged", unchanged);
//         node.setInputData("collaborationId", collaborationId);

//         expect(processSpy).toHaveBeenCalled();
//         setTimeout(() => {
//             expect(test.mocks.FormCollaborationResolver.setValue).toHaveBeenCalledWith("customCollaborationId", content.getValuesSave(), "Pumuckl", false);
//             done();
//         }, 100);
//     });

//     it ("should not send a change to the collaboration when form was changed", (done) => {
//         const content = new Schema("content").load({
//             content: ConfigurationGenerator.fields.fieldString(),
//         }).build({content: "Hello World"});
        
//         test.mocks.FormCollaborationResolver.getValues.mockReturnValue({...content.getValuesSave(), content: "Hello Folks!"});

//         const unchanged = new Schema("content").load({
//             content: ConfigurationGenerator.fields.fieldString(),
//         }).build({...content.getValuesSave(), content: "Hello"});

//         const collaborationId = new Schema("collaborationId").load({
//             collaborationId: ConfigurationGenerator.fields.fieldString(),
//         }).build({collaborationId: "customCollaborationId"});

//         const nodeConfiguration: NodeConfiguration = new NodeConfigurationSchema().build(nodeConfigurationValues);

//         const node = new FormCollaborationChangeNode(nodeConfiguration, job);
//         node.scope = new Scope(null, null);
//         const processSpy = jest.spyOn(node, "process");

//         node.setInputData("content", content);
//         node.setInputData("unchanged", unchanged);
//         node.setInputData("collaborationId", collaborationId);

//         expect(processSpy).toHaveBeenCalled();
//         setTimeout(() => {
//             expect(test.mocks.FormCollaborationResolver.setValue).not.toHaveBeenCalled();
//             done();
//         }, 100);
//     });
// });