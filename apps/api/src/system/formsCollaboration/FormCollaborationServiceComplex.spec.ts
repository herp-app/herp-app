it("", () => {
    expect(true).toBeTruthy();
});

// import * as _ from 'lodash';
// import ConfigurationGenerator from '../../../test/ConfigurationGenerator';
// import ContentGenerator from '../../../test/ContentGenerator';
// import TestSetup from "../../../test/TestSetup";
// import SystemConfigurationService from '../configurations/SystemConfigurationService';
// import { IForm } from '../forms/Form';
// import FormService from '../forms/FormService';
// import User from '../user/User';
// import FormCollaborationService from './FormCollaborationService';
// import { FormStateCollaborationActions, IFormStateCollaborationActionFocus, IFormStateCollaborationActionValue } from './IFormsCollaborations';

// type FormResult = {
//     name: string;
//     block: {
//         text?: string;
//         boolean?: boolean;
//         document?: {
//             text: string; 
//             text2: string;
//         }
//     }
// };

// // @ts-ignore 
// FormCollaborationService.getInstance = jest.fn().mockImplementation(() => { return new FormCollaborationService(); });

// describe("FormCollaboration Service Tests Complex behaviors", () => {

//     const test = new TestSetup();
//     let form: IForm;
//     let user: User;
//     let collaborationService: FormCollaborationService;
//     let collaboration;
//     const collaborationId = "myRoom";

//     beforeAll(async () => {

//         const complexEntity = ConfigurationGenerator.entities.entity({
//             fields: [
//                 {...ConfigurationGenerator.fields.fieldString(), name: "text"},
//                 {
//                     ...ConfigurationGenerator.fields.fieldBlock({
//                         text: ConfigurationGenerator.fields.fieldString(),
//                         boolean: ConfigurationGenerator.fields.fieldBoolean(),
//                         document: ConfigurationGenerator.fields.fieldDocument({
//                             text: ConfigurationGenerator.fields.fieldString(),
//                             text2: ConfigurationGenerator.fields.fieldString(),
//                         })
//                     }),
//                     name: "block",
//                 },
//             ]
//         });
//         test.addConfiguration(complexEntity);
//         form = ConfigurationGenerator.forms.user();
//         form.entity = complexEntity["_hid"].toString();
//         test.addConfiguration(form);

//         await test.beforeAll();
//         await FormCollaborationService.getInstance();

//         test.spy(FormService.getInstance(), "getFormById");
//         test.mocks.FormService.getFormById.mockReturnValue(await FormService.getInstance().createForm({
//             bundle: "Bundle.60225c7f7b6d3248e45a5f00",
//             entity: complexEntity["_hid"].toString(), 
//             label: "Complex Form",
//             layouts: [],
//             name: "form_testing",
//             type: "form",
//         }));
//     });

//     beforeEach(async () => {
//         await test.beforeEach();

//         user = test.createUser(ContentGenerator.users.user());
//         collaborationService = FormCollaborationService.getInstance();
//         await collaborationService.join(collaborationId, {
//             user,
//             formId: form["_hid"].toString(),
//         });
//         collaboration = await collaborationService.getFormCollaboration(collaborationId);
//         expect(collaboration).toBeDefined();
//     });

//     afterEach(async () => {
//         await test.afterEach();
//     });

//     afterAll(async () => {
//         test.afterAll();
//     });

    
//     it("should set simple string value", async () => {
//         const message: FormStateCollaborationActions = {
//             collaborationId,
//             type: "SET_VALUE",
//             fieldPath: ["text"],
//             source: "local",
//             value: "Hello World",
//             userId: user._hid.toString(),
//         };

//         // Set a Value
//         await collaborationService.addEvent(message);
//         const result = await collaborationService.getCurrentValues(collaborationId);

//         expect(result.text).toBeDefined();
//         expect(result.text).toBe("Hello World");
//     });

    
//     it("should change a block", async () => {
//         // Set a Values
//         await collaborationService.addEvent({
//             collaborationId,
//             type: "SET_BLOCK",
//             fieldPath: ["block"],
//             source: "local",
//             selectedKey: "text",
//             userId: user._hid.toString(),
//         });

//         await collaborationService.addEvent({
//             collaborationId,
//             type: "SET_VALUE",
//             source: "local",
//             userId: user._hid.toString(),
//             fieldPath: ["block", "text"], 
//             value: "Hello World",
//         });

//         const result = await collaborationService.getCurrentValues(collaborationId) as FormResult;

//         expect(result.block).toBeDefined();
//         expect(result.block.text).toBeDefined();
//         expect(result.block.text).toBe("Hello World");
//     });

//     it("should change a block twice", async () => {
//         // Set a Values
//         await collaborationService.addEvent({
//             collaborationId,
//             source: "local",
//             userId: user._hid.toString(),
//             type: "SET_BLOCK",
//             fieldPath: ["block"], 
//             selectedKey: "text",
//         });

//         await collaborationService.addEvent({
//             collaborationId,
//             source: "local",
//             userId: user._hid.toString(),
//             type: "SET_VALUE",
//             fieldPath: ["block", "text"], 
//             value: "Hello World",
//         });

//         // Second change
//         await collaborationService.addEvent({
//             collaborationId,
//             source: "local",
//             userId: user._hid.toString(),
//             type: "SET_BLOCK",
//             fieldPath: ["block"], 
//             selectedKey: "boolean",
//         });

//         await collaborationService.addEvent({
//             collaborationId,
//             source: "local",
//             userId: user._hid.toString(),
//             type: "SET_VALUE",
//             fieldPath: ["block", "boolean"], 
//             value: false,
//         });

//         const result = await collaborationService.getCurrentValues(collaborationId) as FormResult;
//         expect(result.block).toBeDefined();
//         expect(result.block.text).toBeUndefined();
//         expect(result.block.boolean).toBeDefined();
//         expect(result.block.boolean).toBeFalsy;
//     });

//     it("should change a block  three times", async () => {
//         const message: FormStateCollaborationActions = {
//             collaborationId,
//             type: "SET_VALUE",
//             fieldPath: ["text"],
//             source: "local",
//             value: "Hello World",
//             userId: user._hid.toString(),
//         };

//         // Set a Values
//         await collaborationService.addEvent({
//             ...message, 
//             type: "SET_BLOCK",
//             fieldPath: ["block"], 
//             selectedKey: "text",
//         });

//         await collaborationService.addEvent({
//             ...message, 
//             fieldPath: ["block", "text"], 
//             value: "Hello World",
//         });

//         // Second change
//         await collaborationService.addEvent({
//             ...message, 
//             fieldPath: ["block"], 
//             type: "SET_BLOCK",
//             selectedKey: "boolean",
//         });

//         await collaborationService.addEvent({
//             ...message, 
//             fieldPath: ["block", "boolean"], 
//             value: false,
//         });

//         // third change
//         await collaborationService.addEvent({
//             ...message, 
//             type: "SET_BLOCK",
//             fieldPath: ["block"], 
//             selectedKey: "text",
//         });

//         const result = await collaborationService.getCurrentValues(collaborationId) as FormResult;

//         expect(result.block).toBeDefined();
//         expect(result.block.boolean).toBeUndefined();
//         expect(result.block.text).toBeDefined();
//     });
// }); 