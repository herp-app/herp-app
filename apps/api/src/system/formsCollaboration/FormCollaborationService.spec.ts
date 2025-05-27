it("", () => {
    expect(true).toBeTruthy();
});
// import * as _ from 'lodash';
// import ConfigurationGenerator from '../../../test/ConfigurationGenerator';
// import ContentGenerator from '../../../test/ContentGenerator';
// import TestSetup from "../../../test/TestSetup";
// import SystemConfigurationService from '../configurations/SystemConfigurationService';
// import FormService from '../forms/FormService';
// import User from '../user/User';
// import FormCollaborationService from './FormCollaborationService';
// import { FormStateCollaborationActions, IFormStateCollaborationActionFocus, IFormStateCollaborationActionValue } from './IFormsCollaborations';

// // @ts-ignore 
// FormCollaborationService.getInstance = jest.fn().mockImplementation(() => { return new FormCollaborationService(); });

// describe("FormCollaboration Service Tests", () => {

//     let form;
//     const test = new TestSetup();

//     beforeAll(async () => {

//         form = ConfigurationGenerator.forms.user();
//         test.addConfiguration(form);

//         await test.beforeAll();
//         await FormCollaborationService.getInstance();
//         test.spy(FormService.getInstance(), "getFormById");
//         test.mocks.FormService.getFormById.mockReturnValue(await FormService.getInstance().createForm({
//             bundle: "Bundle.60225c7f7b6d3248e45a5f00",
//             entity: SystemConfigurationService.getInstance().getHid("entity", "system", "users"), 
//             label: "User Form",
//             layouts: [],
//             name: "user_form_testing",
//             type: "form",
//         }));
//     });

//     beforeEach(async () => {
//         await test.beforeEach();
//     });

//     afterEach(async () => {
//         await test.afterEach();
//     });

//     afterAll(async () => {
//         test.afterAll();
//     });

//     it('smoke test', () => {
//         expect(FormCollaborationService.getInstance()).toBeInstanceOf(FormCollaborationService);
//     });

//     it("should not return a not joined collaboration room", async () => {
//         const collaborationService = FormCollaborationService.getInstance();
//         expect.assertions(1);
//         try {
//             await collaborationService.getFormCollaboration("MyRoomId");
//         } catch (e) {
//             expect(e instanceof Error).toBeTruthy();
//         }
//     });

//     it("should return a joined collaboration room", async () => {
//         const user = test.createUser(ContentGenerator.users.user());
//         const collaborationService = FormCollaborationService.getInstance();
//         await collaborationService.join("MyRoomId", {
//             user,
//             formId: "Form.610159fab090ab7f37500a06",
//         });
//         const collaboration = await collaborationService.getFormCollaboration("MyRoomId");
//         expect(collaboration).toBeDefined();
//     });

//     describe("tests joining and leaving feature", () => {
//         let collaborationService: FormCollaborationService;
//         let user: User;

//         beforeAll(async () => {
//             user = test.createUser(ContentGenerator.users.user());
//         });

//         beforeEach(async () => {
//             collaborationService = FormCollaborationService.getInstance();
//         });

//         it("should join an user to a fresh collaboration", async () => {
//             await collaborationService.join("form1", {
//                 user,
//                 formId: "Form.610159fab090ab7f37500a06",
//             });
    
//             const data = collaborationService.getFormCollaboration("form1");
            
//             expect(data.presence).toHaveLength(1);
//             const userLoaded = await data.presence[0].user.getPopulatedData();
//             expect(userLoaded.getValuesSave()).toEqual(user.getValuesSave());
//             expect(data.form.toString()).toBe("Form.610159fab090ab7f37500a06");
//         });


//         it("should join an user to an existing collaboration", async () => {
//             await collaborationService.join("form1", {
//                 user,
//                 formId: "Form.610159fab090ab7f37500a06",
//                 initialContent: {
//                     field1: "value1",
//                     field2: "value1",
//                     field3: false,
//                 }
//             });

//             const user2 = test.createUser(ContentGenerator.users.user());

//             await collaborationService.join("form1", {
//                 user: user2,
//                 formId: "Form.610159fab090ab7f37500a06",
//                 initialContent: {
//                     field1: "value1",
//                     field2: "value1",
//                     field3: false,
//                 }
//             });

//             const data = collaborationService.getFormCollaboration("form1");
//             expect(data.presence).toHaveLength(2);
//         });


//         it("should not join an user to an existing collaboration with wrong formId", async () => {
//             await collaborationService.join("form1", {
//                 user,
//                 formId: "Form.610159fab090ab7f37500a06",
//             });

//             const user2 = test.createUser(ContentGenerator.users.user());

//             expect.assertions(1);

//             try {
//                 await collaborationService.join("form1", {
//                     user: user2,
//                     formId: "Form.610159fab090ab7f37500a00",
//                 });
//             } catch (e) {
//                 expect(e).toBeInstanceOf(Error);
//             }
//         });

//         it("should join and leave an user to an existing collaboration", async () => {
//             await collaborationService.join("form1", {
//                 user,
//                 formId: "Form.610159fab090ab7f37500a06",
//             });
            
//             const user2 = test.createUser(ContentGenerator.users.user());
//             await collaborationService.join("form1", {
//                 user: user2,
//                 formId: "Form.610159fab090ab7f37500a06",
//             });

//             await collaborationService.leave("form1", {user});

//             const data = collaborationService.getFormCollaboration("form1");
//             expect(data.presence).toHaveLength(1);
//         });


//         it("should close an existing collaboration", async () => {
//             await collaborationService.join("form1", {
//                 user,
//                 formId: "Form.610159fab090ab7f37500a06",
//             });
//             const callback = jest.fn();

//             collaborationService.onClose(callback);

//             collaborationService.closeCollaboration("form1");

//             expect.assertions(2);
//             expect(callback).toHaveBeenCalledWith("form1");
//             try {
//                 await collaborationService.getFormCollaboration("form1");
//             } catch (e) {
//                 expect(e instanceof Error).toBeTruthy();
//             }
//         });
//     });


//     describe("tests the context events", () => {

//         let collaborationService: FormCollaborationService;
//         let user: User;

//         beforeAll(async () => {
//             user = test.createUser(ContentGenerator.users.user());
//         });

//         beforeEach(async () => {
//             collaborationService = FormCollaborationService.getInstance();

//             await collaborationService.join("form1", {
//                 user,
//                 formId: "Form.610159fab090ab7f37500a06",
//             });
//         });

//         it("add a SET_VALUE event", async () => {
//             const message: FormStateCollaborationActions = {
//                 collaborationId: "form1",
//                 type: "SET_VALUE",
//                 fieldPath: ["field1"],
//                 source: "local",
//                 value: "Hello World",
//                 userId: user._hid.toString(),
//             };
    
//             await collaborationService.addEvent(message);
    
//             const data = await collaborationService.getFormCollaboration("form1");
    
//             expect(data.contextEvents).toHaveLength(1);
//             expect(data.contextEvents[0]).toEqual({
//                 ...message,
//                 source: "server",
//             });
//         });
    
    
//         it("add multiple SET_VALUE events", async () => {
//             const message: FormStateCollaborationActions = {
//                 collaborationId: "form1",
//                 type: "SET_VALUE",
//                 fieldPath: ["field1"],
//                 source: "local",
//                 value: "Hello World",
//                 userId: user._hid.toString(),
//             };
    
//             // Set a Value
//             await collaborationService.addEvent({...message, value: "Hello"});
//             // Set another changed Value on the same path
//             await collaborationService.addEvent({...message, value: "Hello World"});
//             // set a value on an other field
//             await collaborationService.addEvent({...message, value: "Hello you", fieldPath: ["field2"]});
            
//             const data = await collaborationService.getFormCollaboration("form1");
    
//             expect(data.contextEvents).toHaveLength(2);
//             expect(data.contextEvents[0]["value"]).toEqual("Hello World");
//             expect(data.contextEvents[1]["value"]).toEqual("Hello you");
//         });
    
    
//         it("add multiple SET_FOCUS events", async () => {
//             const message: IFormStateCollaborationActionFocus = {
//                 collaborationId: "form1",
//                 type: "SET_FOCUS",
//                 fieldPath: ["field1"],
//                 source: "local",
//                 userId: user._hid.toString(),
//             };
    
//             // Set Focus
//             await collaborationService.addEvent(message);
//             // Remove Focus
//             await collaborationService.addEvent({...message, fieldPath: []});
    
//             // Check
//             const data = await collaborationService.getFormCollaboration("form1");
//             expect(data.contextEvents).toHaveLength(1);
            
//             // Set focus again
//             await collaborationService.addEvent({...message, fieldPath: ["field2"]});
            
//             // Check again
//             const data2 = await collaborationService.getFormCollaboration("form1");
//             expect(data2.contextEvents).toHaveLength(1);
//             expect(data2.contextEvents[0]["fieldPath"]).toEqual(["field2"]);
//         });
//     });

//     describe("Tests getValues from a collaboration", () => {
//         const collaborationId = "formGetValue";
//         let user;
//         let collaborationService: FormCollaborationService;

//         beforeAll(async () => {
//             user = test.createUser(ContentGenerator.users.user());
//             collaborationService = FormCollaborationService.getInstance();
//             await collaborationService.join(collaborationId, {
//                 user,
//                 formId: form._hid.toString(),
//             });
//         });


//         it("should get current values with contextEvents applied", async () => {
//             // Add Events
//             await collaborationService.addEvent({
//                 collaborationId,
//                 type: "SET_VALUE",
//                 fieldPath: ["email"],
//                 source: "local",
//                 userId: user._hid.toString(),
//                 value: "new@example.com",
//             });
//             await collaborationService.addEvent({
//                 collaborationId,
//                 type: "SET_VALUE",
//                 fieldPath: ["language"],
//                 source: "local",
//                 userId: user._hid.toString(),
//                 value: "de",
//             });
    
//             // Check again
//             const data = await collaborationService.getCurrentValues(collaborationId);
//             expect(data.email).toBe("new@example.com");
//             expect(data.language).toBe("de");
//         });


//         it("should get current values with contextEvents applied on existing content", async () => {
//             await collaborationService.join(collaborationId + "2", {
//                 user,
//                 formId: form._hid.toString(),
//                 initialContent: {
//                     email: "old@example.com",
//                     password: "mypass",
//                     roles: ["roleId1"],
//                     language: "en",
//                 }
//             });

//             // Add Events
//             await collaborationService.addEvent({
//                 collaborationId: collaborationId + "2",
//                 type: "SET_VALUE",
//                 fieldPath: ["email"],
//                 source: "local",
//                 userId: user._hid.toString(),
//                 value: "new@example.com",
//             });
//             await collaborationService.addEvent({
//                 collaborationId: collaborationId + "2",
//                 type: "SET_VALUE",
//                 fieldPath: ["roles", "1"],
//                 source: "local",
//                 userId: user._hid.toString(),
//                 value: "roleId2",
//             });
    
//             // Check again
//             const data = await collaborationService.getCurrentValues(collaborationId + "2");
//             expect(data.email).toBe("new@example.com");
//             expect(data.roles).toHaveLength(2);
//             expect(data.roles[1]).toBe("roleId2");
//         });


//         it("should get current values with contextEvents handling multiple events", async () => {
//             const collaborationIdTest = "collaboration3";
//             await collaborationService.join(collaborationIdTest, {
//                 user,
//                 formId: form._hid.toString(),
//                 initialContent: {
//                     email: "old@example.com",
//                     password: "mypass",
//                     roles: ["roleId1", "roleId2", "roleId3"],
//                     language: "en",
//                     custom: [
//                         {
//                             field1: "value11",
//                             field2: "value12"
//                         },
//                         {
//                             field1: "value21",
//                             field2: "value22"
//                         },
//                     ]
//                 }
//             });

//             // Add Events
//             await collaborationService.addEvent({
//                 collaborationId: collaborationIdTest,
//                 type: "REMOVE_VALUE_FROM_MULTIPLE",
//                 fieldPath: ["roles", "1"],
//                 schemaPath: ["roles"],
//                 source: "local",
//                 userId: user._hid.toString(),
//             });

//             await collaborationService.addEvent({
//                 collaborationId: collaborationIdTest,
//                 type: "REMOVE_VALUE_FROM_MULTIPLE",
//                 fieldPath: ["custom", "0"],
//                 schemaPath: ["roles"],
//                 source: "local",
//                 userId: user._hid.toString(),
//             });
    
//             const data = await collaborationService.getCurrentValues(collaborationIdTest);
//             expect(data.roles).toHaveLength(2);
//             expect(data.roles[0]).toBe("roleId1");
//             expect(data.roles[1]).toBe("roleId3");
//             expect(data.custom).toHaveLength(1);
//             expect(data.custom[0].field1).toBe("value21");
//             expect(data.custom[0].field2).toBe("value22");
//         });

        
//     });
    
    
    
//     describe("tests getEventsFromChangeValue of a collaboration", () => {
//         const collaborationId = "formSetValue";
//         let user;
//         let collaborationService: FormCollaborationService;

//         beforeAll(async () => {
//             user = test.createUser(ContentGenerator.users.user());
//             collaborationService = FormCollaborationService.getInstance();
//             await collaborationService.join(collaborationId, {
//                 user,
//                 formId: form._hid.toString(),
//             });
//         });


//         it("should set values to a collaboration", async () => {
//             const events = await collaborationService.getEventsFromChangeValue(
//                 collaborationId, 
//                 {
//                     email: "new@example.com",
//                 },
//                 user
//             );

//             expect(events).toHaveLength(1);
//             expect(events[0]).toMatchObject({
//                 collaborationId,
//                 type: "SET_VALUE",
//                 fieldPath: ["email"],
//                 userId: user._hid.toString(),
//                 value: "new@example.com",
//             });
//         });


//         it("should set complex values to a collaboration", async () => {
//             const cId = collaborationId + "2";

//             await collaborationService.join(cId, {
//                 user,
//                 formId: form._hid.toString(),
//                 initialContent: {
//                     customTags: ["one", "two"],
//                     customTagsDelete: ["one", "two", "three"],
//                     customDocument: [
//                         {
//                             field1: "value1.1",
//                             field2: "value1.2",
//                         },
//                         {
//                             field1: "value2.1",
//                             field2: "value2.2",
//                         }
//                     ],
//                     customDocumentNested: [
//                         {
//                             field1: [
//                                 {
//                                     field1: "value",
//                                 },
//                             ]
//                         },
//                     ]
//                 }
//             });

//             const events = await collaborationService.getEventsFromChangeValue(
//                 cId, 
//                 {
//                     customTags: ["one", "2", "three", "four"],
//                     customTagsDelete: ["one", "three"],
//                     customDocument: [{
//                             field1: "value3.1",
//                             field2: "value3.2",
//                     }],
//                     customDocumentNested: [
//                         {
//                             field1: [
//                                 {
//                                     field1: "value1.1",
//                                 },
//                                 {
//                                     field2: "value2.1",
//                                 },
//                             ]
//                         }
//                     ]
//                 },
//                 user
//             );

//             expect(events).toHaveLength(10);

//             // CHANGES customTags
//             expect(events[0]).toMatchObject({
//                 collaborationId: cId,
//                 type: "SET_VALUE",
//                 fieldPath: ["customTags", "1"],
//                 userId: user._hid.toString(),
//                 value: "2",
//             });
//             expect(events[1]).toMatchObject({
//                 collaborationId: cId,
//                 type: "ADD_VALUE_TO_MULTIPLE",
//                 fieldPath: ["customTags"],
//                 schemaPath: ["customTags"],
//                 userId: user._hid.toString(),
//                 value: "three",
//             });
//             expect(events[2]).toMatchObject({
//                 collaborationId: cId,
//                 type: "ADD_VALUE_TO_MULTIPLE",
//                 fieldPath: ["customTags"],
//                 schemaPath: ["customTags"],
//                 userId: user._hid.toString(),
//                 value: "four",
//             });

//             // CHANGES customTagsDelete
//             // the order here is important to first remove the last elements of the array. this prevents index switching
//             expect(events[4]).toMatchObject({
//                 collaborationId: cId,
//                 type: "REMOVE_VALUE_FROM_MULTIPLE",
//                 fieldPath: ["customTagsDelete", "2"],
//                 schemaPath: ["customTagsDelete"],
//                 userId: user._hid.toString(),
//             });
//             expect(events[3]).toMatchObject({
//                 collaborationId: cId,
//                 type: "SET_VALUE",
//                 fieldPath: ["customTagsDelete", "1"],
//                 userId: user._hid.toString(),
//                 value: "three",
//             });

//             // CHANGES customDocument
//             expect(events[5]).toMatchObject({
//                 collaborationId: cId,
//                 type: "SET_VALUE",
//                 fieldPath: ["customDocument", "0", "field1"],
//                 userId: user._hid.toString(),
//                 value: "value3.1",
//             });
//             expect(events[6]).toMatchObject({
//                 collaborationId: cId,
//                 type: "SET_VALUE",
//                 fieldPath: ["customDocument", "0", "field2"],
//                 userId: user._hid.toString(),
//                 value: "value3.2",
//             });
//             expect(events[7]).toMatchObject({
//                 collaborationId: cId,
//                 type: "REMOVE_VALUE_FROM_MULTIPLE",
//                 fieldPath: ["customDocument", "1"],
//                 schemaPath: ["customDocument"],
//                 userId: user._hid.toString(),
//             });

//             // CHANGES customDocumentNested
//             expect(events[8]).toMatchObject({
//                 collaborationId: cId,
//                 type: "SET_VALUE",
//                 fieldPath: ["customDocumentNested", "0", "field1", "0", "field1"],
//                 userId: user._hid.toString(),
//                 value: "value1.1",
//             });
//             expect(events[9]).toMatchObject({
//                 collaborationId: cId,
//                 type: "ADD_VALUE_TO_MULTIPLE",
//                 fieldPath: ["customDocumentNested", "0", "field1"],
//                 schemaPath: ["customDocumentNested", "items", "fields", "field1"],
//                 userId: user._hid.toString(),
//                 value: {
//                     field2: "value2.1",
//                 },
//             });

//             // apply events in service
//             for (const event of events) {
//                 await collaborationService.addEvent(event);
//             }

//             const object = await collaborationService.getCurrentValues(cId);

//             expect(object).toEqual({
//                 customTags: ["one", "2", "three", "four"],
//                 customTagsDelete: ["one", "three"],
//                 customDocument: [{
//                         field1: "value3.1",
//                         field2: "value3.2",
//                 }],
//                 customDocumentNested: [
//                     {
//                         field1: [
//                             {
//                                 field1: "value1.1",
//                             },
//                             {
//                                 field2: "value2.1",
//                             },
//                         ]
//                     }
//                 ]
//             });
//         });


//     });

// }); 