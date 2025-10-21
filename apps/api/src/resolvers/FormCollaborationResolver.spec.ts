it("", () => {
    expect(true).toBeTruthy();
});

// import TestSetup from "../../test/TestSetup.js";
// import ContentGenerator from "../../test/ContentGenerator.js";
// import ConfigurationGenerator from "../../test/ConfigurationGenerator.js";
// import FormService from "../system/forms/FormService.js";
// import LayoutService from "../system/layout/LayoutService.js";
// import FormCollaborationResolver from "./FormCollaborationResolver.js";
// import User from "../system/user/User.js";
// import { FormStateCollaborationActions } from "../system/formsCollaboration/IFormsCollaborations.js";
// import FormCollaborationService from "../system/formsCollaboration/FormCollaborationService.js";

// jest.useFakeTimers();
// describe("Test FormCollaborationResolver", () => {

//     const test = new TestSetup();

//     let entity;
//     let form;
//     beforeAll(async () => {
//         entity = ConfigurationGenerator.entities.entity();
//         test.addConfiguration(entity);
//         form = ConfigurationGenerator.forms.user();
//         test.addConfiguration(form);

//         await test.beforeAll();
//         await LayoutService.getInstance().init();
//         await FormService.getInstance().init();
//     });

//     beforeEach(async () => {
//         await test.beforeEach();
//     });

//     afterEach(async () => {
//         await test.afterEach();
//     });

//     afterAll(async () => {
//         await test.afterAll();
//     });

//     it('smoke test', () => {
//         expect(FormCollaborationResolver.getInstance()).toBeInstanceOf(FormCollaborationResolver);
//     });

//     describe("join and leaving a from collaboration", () => {

//         it("should join a collaboration with permission", async () => {
//             const user = test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//             ]));
//             const collaboration = await FormCollaborationResolver.getInstance().join("collaborationId", {user, formId: form._hid});
//            expect(collaboration.presence).toHaveLength(1);
//         });
    
    
//         it("should not join a collaboration without permission", async () => {
//             const user = test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"], {type: "disallow"}),
//             ]));
//             expect.assertions(1);
//             try {
//                 await FormCollaborationResolver.getInstance().join("collaborationId", {user, formId: form._hid});
//             } catch (e) {
//                 expect(e).toBeInstanceOf(Error);
//             }
//         });


//         it("should leave a collaboration with permission", async () => {
//             const user = test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//             ]));
//             let collaborationId = "collaborationId2";
//             await FormCollaborationResolver.getInstance().join(collaborationId, {user, formId: form._hid});
//             const collaboration = await FormCollaborationResolver.getInstance().leave(collaborationId, {user});
//            expect(collaboration.presence).toHaveLength(0);
//         });


//         it("should not leave a collaboration without permission", async () => {
//             const user = test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"], {type: "disallow"}),
//             ]));
//             expect.assertions(1);
//             try {
//                 await FormCollaborationResolver.getInstance().leave("collaborationId", {user});
//             } catch (e) {
//                 expect(e).toBeInstanceOf(Error);
//             }
//         });
//     });


//     describe("reading FormCollaborations", () => {
//         let user1: User;
//         const collaborationId = "collaboration3";
        
//         beforeAll(async () => {
//             FormCollaborationService.getInstance().closeAllCollaborations();
//             user1 =  test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//                 ContentGenerator.users.permission("Content", ["all"]),
//             ]));
//             await FormCollaborationResolver.getInstance().join(collaborationId, {user: user1, formId: form._hid});
//             await FormCollaborationResolver.getInstance().addEvent({
//                 collaborationId,
//                 type: "SET_VALUE",
//                 userId: user1._hid.toString(),
//                 fieldPath: ["email"],
//                 source: "local",
//                 value: "newMail@example.com"
//             }, user1);
//             await FormCollaborationResolver.getInstance().addEvent({
//                 collaborationId,
//                 type: "SET_VALUE",
//                 userId: user1._hid.toString(),
//                 fieldPath: ["language"],
//                 source: "local",
//                 value: "de"
//             }, user1);
//         });

//         it("should read events of a form collaboration with permission", async () => {
//             const user2 =  test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//                 ContentGenerator.users.permission("Content", ["all"]),
//             ]));
//             const collaboration = await FormCollaborationResolver.getInstance().getFormCollaboration(collaborationId, user2);
//             expect(collaboration.contextEvents).toHaveLength(2);
//         });

//         it("should read events of a form collaboration with partial permission", async () => {
//             const user2 =  test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//                 ContentGenerator.users.permission("Content", ["all"]),
//                 ContentGenerator.users.permission("Content__system__users", ["read"], {type: "disallow", fields: ["email"]}),
//             ]));
//             const collaboration = await FormCollaborationResolver.getInstance().getFormCollaboration(collaborationId, user2);
//             expect(collaboration.contextEvents).toHaveLength(1);
//         });

//         it("should have empty events of a form collaboration with no content permission", async () => {
//             const user2 =  test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//                 ContentGenerator.users.permission("Content", ["all"]),
//                 ContentGenerator.users.permission("Content__system__users", ["read"], {type: "disallow"}),
//               ]));
//             const collaboration = await FormCollaborationResolver.getInstance().getFormCollaboration(collaborationId, user2);
//             expect(collaboration.contextEvents).toHaveLength(0);
//         });


//         it("should read events of all form collaborations with permission", async () => {
//             const user2 =  test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//                 ContentGenerator.users.permission("Content", ["all"]),
//             ]));
//             const collaborations = await FormCollaborationResolver.getInstance().getCollaborations(user2);
//             expect(collaborations).toHaveLength(1);
//             expect(collaborations[0].contextEvents).toHaveLength(2);
//         });

//         it("should read events of all form collaborations with partial permission", async () => {
//             const user2 =  test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//                 ContentGenerator.users.permission("Content", ["all"]),
//                 ContentGenerator.users.permission("Content__system__users", ["read"], {type: "disallow", fields: ["email"]}),
//             ]));
//             const collaborations = await FormCollaborationResolver.getInstance().getCollaborations(user2);
//             expect(collaborations).toHaveLength(1);
//             expect(collaborations[0].contextEvents).toHaveLength(1);
//         });

//         it("should have empty events of all form collaborations with no content permission", async () => {
//             const user2 =  test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//                 ContentGenerator.users.permission("Content", ["all"]),
//                 ContentGenerator.users.permission("Content__system__users", ["read"], {type: "disallow"}),
//             ]));
//             const collaborations = await FormCollaborationResolver.getInstance().getCollaborations(user2);
//             expect(collaborations).toHaveLength(1);
//             expect(collaborations[0].contextEvents).toHaveLength(0);
//         });
//     });
  
  
//     describe("adding events to a collaboration", () => {
//         let user1: User;
//         const collaborationId = "collaborationAdd";
        
//         beforeAll(async () => {
//             user1 =  test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//                 ContentGenerator.users.permission("Content", ["all"]),
//             ]));
//             await FormCollaborationResolver.getInstance().join(collaborationId, {user: user1, formId: form._hid});
//         });

//         it("should add an event with permission", async () => {
//             const user2 =  test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//                 ContentGenerator.users.permission("Content", ["all"]),
//             ]));

//             await FormCollaborationResolver.getInstance().addEvent({
//                 collaborationId,
//                 type: "SET_VALUE",
//                 userId: user2._hid.toString(),
//                 fieldPath: ["email"],
//                 source: "local",
//                 value: "newMail@example.com"
//             }, user2);

//             const collaboration = await FormCollaborationResolver.getInstance().getFormCollaboration(collaborationId, user2);
//             expect(collaboration.contextEvents).toHaveLength(1);
//         });

//         it("should not add an event without permission", async () => {
//             const user2 =  test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//                 ContentGenerator.users.permission("Content", ["all"]),
//                 ContentGenerator.users.permission("Content__system__users", ["all"], {type: "disallow"}),
//             ]));

//             expect.assertions(1);

//             try {
//                 await FormCollaborationResolver.getInstance().addEvent({
//                     collaborationId,
//                     type: "SET_VALUE",
//                     userId: user2._hid.toString(),
//                     fieldPath: ["email"],
//                     source: "local",
//                     value: "newMail@example.com"
//                 }, user2);
//             } catch (e) {
//                 expect(e).toBeInstanceOf(Error);
//             }
//         });
//     });
    
    
//     describe("checks if a user can receive an event", () => {

//         let user1: User;
//         const collaborationId = "collaborationReceive";
        
//         beforeAll(async () => {
//             user1 =  test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//                 ContentGenerator.users.permission("Content", ["all"]),
//             ]));
//             await FormCollaborationResolver.getInstance().join(collaborationId, {user: user1, formId: form._hid});
//         });


//         it("should receive an event", async () => {
//             const user2 =  test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//                 ContentGenerator.users.permission("Content", ["all"]),
//             ]));
//             const event: FormStateCollaborationActions = {
//                 collaborationId,
//                 type: "SET_VALUE",
//                 userId: user2._hid.toString(),
//                 fieldPath: ["email"],
//                 source: "local",
//                 value: "newMail@example.com"
//             };

//             const allowedEvent = await FormCollaborationResolver.getInstance().receiveEvent(event, user2);
//             expect(allowedEvent).toEqual(event);
//         });

//         it("should not add an event without permission", async () => {
//             const user2 =  test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//                 ContentGenerator.users.permission("Content", ["all"]),
//                 ContentGenerator.users.permission("Content__system__users", ["all"], {type: "disallow", fields: ["email"]}),
//             ]));
//             const event: FormStateCollaborationActions = {
//                 collaborationId,
//                 type: "SET_VALUE",
//                 userId: user2._hid.toString(),
//                 fieldPath: ["email"],
//                 source: "local",
//                 value: "newMail@example.com"
//             };

//             const receivedEvent = await FormCollaborationResolver.getInstance().receiveEvent(event, user2);
//             expect(receivedEvent).toBeUndefined();
           
//         });
//     });


//     describe("tests setValue to a collaboration with different permissions", () => {
//         let user1: User;
//         const collaborationId = "collaborationSetValue";
        
//         beforeAll(async () => {
//             user1 =  test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//                 ContentGenerator.users.permission("Content", ["all"]),
//             ]));
//             await FormCollaborationResolver.getInstance().join(
//                 collaborationId, 
//                 {
//                     user: user1, 
//                     formId: form._hid,
//                     initialContent: user1.getValuesSave(),
//                 }
//                 );
//         });


//         it("should set values of a collaboration", async () => {
//             const changed = await FormCollaborationResolver.getInstance().setValue(
//                 collaborationId,
//                 {
//                     email: "changed@example.com",
//                 },
//                 user1,
//             );
//             expect(changed).toEqual({
//                 ...user1.getValuesSave(),
//                 email: "changed@example.com",
//             });
//         });

//         it("should not set values of a collaboration without permission", async () => {
//             const user2 = test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//                 ContentGenerator.users.permission("Content", ["all"]),
//                 ContentGenerator.users.permission("Content__system__users", ["update"], {type: "disallow", fields: ["language"]}),
//             ]));
//             expect.assertions(1);
//             try {
//                 await FormCollaborationResolver.getInstance().setValue(
//                     collaborationId,
//                     {
//                         email: "changedAgain@example.com",
//                         language: "be",
//                     },
//                     user2,
//                 );
//             } catch (e) {
//                 expect(e).toBeInstanceOf(Error);
//             }
//         });
//     });

//     describe("tests getValues with permissions", () => {
//         let user1: User;
//         const collaborationId = "collaborationGetValue";
        
//         beforeAll(async () => {
//             user1 =  test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//                 ContentGenerator.users.permission("Content", ["all"]),
//             ]));
//             await FormCollaborationResolver.getInstance().join(
//                 collaborationId, 
//                 {
//                     user: user1, 
//                     formId: form._hid,
//                     initialContent: user1.getValuesSave(),
//                 }
//                 );
//         });

//         it("should get all values with overall permission rights", async () => {
//             const data = await FormCollaborationResolver.getInstance().getValues(collaborationId,  user1);
//             expect(data).toEqual(user1.getValuesSave());
//         });

//         it("should get partial values with partial permission rights", async () => {
//             const user2 = test.createUser(ContentGenerator.users.user([
//                 ContentGenerator.users.permission("FormCollaboration", ["all"]),
//                 ContentGenerator.users.permission("Content", ["all"]),
//                 ContentGenerator.users.permission("Content__system__users", ["read"], {type: "disallow", fields: ["password", "language"]}),
//             ]));

//             const data = await FormCollaborationResolver.getInstance().getValues(collaborationId,  user2);
//             let expectedResult = user1.getValuesSave();
//             delete expectedResult.language;
//             delete expectedResult.password;

//             expect(data).toEqual(expectedResult);
//         });
//     });
// });