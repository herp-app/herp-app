import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../../test/ContentGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { IPermission } from "./Permission.js";
import type { IFieldReferenceMultiple } from "../fields/fields/FieldReferenceMultiple.js";
import type { IFieldMultiple } from "../fields/fields/FieldMultiple.js";
import type Role from "../user/Role.js";
import HerpId from "../utils/idProvider/IdProvider.js";
import PermissionChecker from "./PermissionChecker.js";
import PermissionService from "./PermissionService.js";
import SchemaService from "../schemas/SchemaService.js";
import Schema from "../schemas/Schema.js";
import ContentService from "../content/ContentService.js";
import SystemConfigurationService from "../configurations/SystemConfigurationService.js";
import tenantSystemConfiguration from "../configurations/TenantSystemConfigurations.js";
import { actingAppRole } from "./actingApp.js";

/**
 * @file Specs of the permission checker: loose and strict access, filters and fields, populated
 * references, `Special` grants, own actions, a disallow beating an allow of the same schema in one
 * role whatever their order, grant schemas that cover their schema and its descendants by whole
 * `__` segment only, and the roles an app acting as the user holds.
 */

describe("PermissionChecker tests", () => {

    const test = new TestSetup();
    const ps = PermissionService.getInstance();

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


    describe("hasAccess tests", () => {

        it("admin permission", async () => {
            const roleAdmin = test.createRole(ContentGenerator.users.role([ContentGenerator.users.permission("Special", ["all"], {fields: ["admin"]})]));
            const role = test.createRole(ContentGenerator.users.role([ContentGenerator.users.permission("Content", ["all"], {type: "disallow"})]));
            const permission = ps.schema.build(ContentGenerator.users.permission("Content__system__users", ["create"]));

            const checker = new PermissionChecker(permission, [roleAdmin, role]);

            expect(checker.hasAccess()).toBeTruthy();
        });

        it("overall permission", async () => {
            const role = test.createRole(ContentGenerator.users.role([ContentGenerator.users.permission("Content", ["all"])]));
            const permission = ps.schema.build(ContentGenerator.users.permission("Content__system__users", ["create"]));

            const checker = new PermissionChecker(permission, [role]);

            expect(checker.hasAccess()).toBeTruthy();
        });

        it("allow all, exclude a schema", async () => {
            const role = test.createRole(
                ContentGenerator.users.role([
                    ContentGenerator.users.permission("Content", ["all"]),
                    ContentGenerator.users.permission("Content__system__users", ["all"], {type: "disallow"}),
                ])
            );
            const permission = ps.schema.build(ContentGenerator.users.permission("Content__system__users", ["create"]));

            const checker = new PermissionChecker(permission, [role]);

            expect(checker.hasAccess()).toBeFalsy();
        });

        // The last entry setting access decides, but an allow and a disallow of the same schema in
        // one role are no matter of order: the disallow wins either way.
        it("a disallow beats an allow of the same schema in one role, in either order", async () => {
            const permission = ps.schema.build(ContentGenerator.users.permission("Content__system__users", ["create"]));
            const allow = ContentGenerator.users.permission("Content__system__users", ["create"]);
            const disallow = ContentGenerator.users.permission("Content__system__users", ["create"], {type: "disallow"});

            for (const entries of [[allow, disallow], [disallow, allow]]) {
                const checker = new PermissionChecker(permission, [test.createRole(ContentGenerator.users.role(entries))]);
                expect([checker.hasAccess() === true, checker.hasAccessStrict({_hid: "x"})]).toEqual([false, false]);
            }
        });
        it("no permission", async () => {
            const role = test.createRole(
                ContentGenerator.users.role([]),
            );
            const permission = ps.schema.build(ContentGenerator.users.permission("Content__system__users", ["read"]));

            const checker = new PermissionChecker(permission, [role]);

            expect(checker.hasAccess()).toBeFalsy();
        });

        it("simple create permission", async () => {
            const roleManager = test.createRole(ContentGenerator.users.role([ContentGenerator.users.permission("Content__system__users", ["create"])]));
            const roleUser = test.createRole(ContentGenerator.users.role([ContentGenerator.users.permission("Content__system__users", ["read"])]));

            const requestPermission = ps.schema.build(ContentGenerator.users.permission("Content__system__users", ["create"]));

            const checkerManager = new PermissionChecker(requestPermission, [roleManager]);
            const checkerUser = new PermissionChecker(requestPermission, [roleUser]);
            const checkerMixed = new PermissionChecker(requestPermission, [roleUser, roleManager]);

            expect(checkerManager.hasAccess()).toBeTruthy();
            expect(checkerUser.hasAccess()).toBeFalsy();
            expect(checkerMixed.hasAccess()).toBeTruthy();
        });

        it("Concurrent Roles - one role allows, one disallow", async () => {
            const role1 = test.createRole(ContentGenerator.users.role([ContentGenerator.users.permission("Content", ["all"])]));
            const role2 = test.createRole(ContentGenerator.users.role([ContentGenerator.users.permission("Content__finance", ["all"], {type: "disallow"})]));
    
            const permission = ps.schema.build(ContentGenerator.users.permission("Content__finance__bills", ["read"]));
    
            const checker = new PermissionChecker(permission, [role1, role2]);
    
            expect(checker.hasAccess()).toBeTruthy();
        });


        describe("fullAccess tests", () => {
            it("should have fullAccess", async () => {
                const role1 = test.createRole(ContentGenerator.users.role([
                    ContentGenerator.users.permission("Personas", ["all"]),
                    ContentGenerator.users.permission("Personas", ["read"], {type: "disallow", filter: "{\"name\": {\"$in\": [\"backup-management\"]}}"}),
                    ContentGenerator.users.permission("Content", ["read"]),
                ]));
    
                const role2 = test.createRole(ContentGenerator.users.role([]));
        
                const permissionFinanceRead = ps.schema.build(ContentGenerator.users.permission("Content__inquiry__customer", ["read"]));
        
                const checker = new PermissionChecker(permissionFinanceRead, [role1, role2]);
    
                expect(checker.hasAccess()).toBeTruthy();
                expect(checker.fullAccess).toBeTruthy();
            });

            it("should set fullAccess correct based on multiple roles and filter", async () => {
                const role1 = test.createRole(ContentGenerator.users.role([
                    ContentGenerator.users.permission("Personas", ["all"]),
                    ContentGenerator.users.permission("Personas", ["read"], {type: "disallow", filter: "{\"name\": {\"$in\": [\"backup-management\"]}}"}),
                    ContentGenerator.users.permission("Content", ["read"]),
                ]));
    
                const role2 = test.createRole(ContentGenerator.users.role([]));
        
                const permissionFinanceRead = ps.schema.build(ContentGenerator.users.permission("Personas", ["read"]));
        
                const checker = new PermissionChecker(permissionFinanceRead, [role1, role2]);
    
                expect(checker.hasAccess()).toBeTruthy();
                expect(checker.fullAccess).toBeFalsy();
            });

            it("should set fullAccess correct based on multiple roles and fields", async () => {
                const role1 = test.createRole(ContentGenerator.users.role([
                    ContentGenerator.users.permission("Personas", ["all"]),
                    ContentGenerator.users.permission("Personas", ["read"], {type: "disallow", fields: ["name"]}),
                    ContentGenerator.users.permission("Content", ["read"]),
                ]));
    
                const role2 = test.createRole(ContentGenerator.users.role([]));
        
                const permissionFinanceRead = ps.schema.build(ContentGenerator.users.permission("Personas", ["read"]));
        
                const checker = new PermissionChecker(permissionFinanceRead, [role1, role2]);
    
                expect(checker.hasAccess()).toBeTruthy();
                expect(checker.fullAccess).toBeFalsy();
            });
        });

        describe("hasAccess disallow", () => {
            it("Allow all and exclude partial permissions", async () => {
                const role = test.createRole(ContentGenerator.users.role([
                    ContentGenerator.users.permission("Content", ["all"]),
                    ContentGenerator.users.permission("Content__finance", ["all"], {type: "disallow"}),
                    ContentGenerator.users.permission("Content__logistics__tours", ["update"], {type: "disallow"}),
                ]));
        
                const permissionFinanceRead = ps.schema.build(ContentGenerator.users.permission("Content__finance__bills", ["read"]));
                const permissionInsuranceCreate = ps.schema.build(ContentGenerator.users.permission("Content__insurance", ["create"]));
                const permissionLogisticToursUpdate = ps.schema.build(ContentGenerator.users.permission("Content__logistics__tours", ["update"]));
                const permissionLogisticDriverUpdate = ps.schema.build(ContentGenerator.users.permission("Content__logistics__driver", ["update"]));
        
                const checkerFinance = new PermissionChecker(permissionFinanceRead, [role]);
                const checkerInsuranceCreate = new PermissionChecker(permissionInsuranceCreate, [role]);
                const checkerLogisticToursUpdate = new PermissionChecker(permissionLogisticToursUpdate, [role]);
                const checkerLogisticDriverUpdate = new PermissionChecker(permissionLogisticDriverUpdate, [role]);

                expect(checkerFinance.hasAccess()).toBeFalsy();
                expect(checkerInsuranceCreate.hasAccess()).toBeTruthy();
                expect(checkerLogisticToursUpdate.hasAccess()).toBeFalsy();
                expect(checkerLogisticDriverUpdate.hasAccess()).toBeTruthy();
            });

        });

        describe("hasAccess filters", () => {
            it("Disallow all but allow content only with a filter", async () => {
                const role = test.createRole(ContentGenerator.users.role([
                    ContentGenerator.users.permission("Content", ["all"]),
                    ContentGenerator.users.permission("Content__finance", ["all"], {type: "disallow"}),
                    ContentGenerator.users.permission("Content__finance__bills", ["read"], {filter: '{"state": {"$eq": "done"}}'}),
                ]));
        
                const permissionFinanceBill = ps.schema.build(ContentGenerator.users.permission("Content__finance__bills", ["read"]));
                const permissionFinanceCosts = ps.schema.build(ContentGenerator.users.permission("Content__finance__costs", ["read"]));
        
                const checkerFinanceBill = new PermissionChecker(permissionFinanceBill, [role]);
                const checkerFinanceCosts = new PermissionChecker(permissionFinanceCosts, [role]);


                expect(checkerFinanceBill.hasAccess()).toBeTruthy();
                expect(checkerFinanceCosts.hasAccess()).toBeFalsy();
            });

            it("Allows all but disallow content only with a filter", async () => {
                const role = test.createRole(ContentGenerator.users.role([
                    ContentGenerator.users.permission("Content", ["all"]),
                    ContentGenerator.users.permission("Content__finance__bills", ["read"], {type: "disallow", filter: '{"state": {"$eq": "done"}}'}),
                ]));
        
                const permissionFinanceBill = ps.schema.build(ContentGenerator.users.permission("Content__finance__bills", ["read"]));
                const checkerFinanceBill = new PermissionChecker(permissionFinanceBill, [role]);

                expect(checkerFinanceBill.hasAccess()).toBeTruthy();
            });
        });

        describe("hasAccess fields", () => {
            it("Disallow all but allow content only for a field", async () => {
                const role = test.createRole(ContentGenerator.users.role([
                    ContentGenerator.users.permission("Content", ["all"]),
                    ContentGenerator.users.permission("Content__finance", ["all"], {type: "disallow"}),
                    ContentGenerator.users.permission("Content__finance__bills", ["read"], {fields: ["status", "type"]}),
                ]));
        
                const permissionFinanceBill = ps.schema.build(ContentGenerator.users.permission("Content__finance__bills", ["read"]));
                const permissionFinanceCosts = ps.schema.build(ContentGenerator.users.permission("Content__finance__costs", ["read"]));
        
                const checkerFinanceBill = new PermissionChecker(permissionFinanceBill, [role]);
                const checkerFinanceCosts = new PermissionChecker(permissionFinanceCosts, [role]);

                expect(checkerFinanceBill.hasAccess()).toBeTruthy();
                expect(checkerFinanceCosts.hasAccess()).toBeFalsy();
            });

            it("Allows all but disallow content only for fields", async () => {
                const role = test.createRole(ContentGenerator.users.role([
                    ContentGenerator.users.permission("Content", ["all"]),
                    ContentGenerator.users.permission("Content__finance__bills", ["read"], {type: "disallow", fields: ["status", "type"]}),
                ]));
        
                const permissionFinanceBill = ps.schema.build(ContentGenerator.users.permission("Content__finance__bills", ["read"]));
                const checkerFinanceBill = new PermissionChecker(permissionFinanceBill, [role]);

                expect(checkerFinanceBill.hasAccess()).toBeTruthy();
            });
        });
    });

    describe("hasAccessStrict tests", () => {
        const content: IValues = {_hid: "id", type: "bill", status: "done", amount: 12, currency: "€"};

        it("admin permission", async () => {
            const roleAdmin = test.createRole(ContentGenerator.users.role([ContentGenerator.users.permission("Special", ["all"], {fields: ["admin"]})]));
            const role = test.createRole(ContentGenerator.users.role([ContentGenerator.users.permission("Content", ["all"], {type: "disallow"})]));
            const permission = ps.schema.build(ContentGenerator.users.permission("Content__system__users", ["create"]));

            const checker = new PermissionChecker(permission, [roleAdmin, role]);

            expect(checker.hasAccessStrict(content)).toBeTruthy();
        });

        it("overall permission", async () => {
            const role = test.createRole(ContentGenerator.users.role([ContentGenerator.users.permission("Content", ["all"])]));
            const permission = ps.schema.build(ContentGenerator.users.permission("Content__system__users", ["create"]));

            const checker = new PermissionChecker(permission, [role]);

            expect(checker.hasAccessStrict(content)).toBeTruthy();
        });

        it("simple create permission", async () => {
            const roleManager = test.createRole(ContentGenerator.users.role([ContentGenerator.users.permission("Content__system__users", ["create"])]));
            const roleUser = test.createRole(ContentGenerator.users.role([ContentGenerator.users.permission("Content__system__users", ["read"])]));

            const requestPermission = ps.schema.build(ContentGenerator.users.permission("Content__system__users", ["create"]));

            const checkerManager = new PermissionChecker(requestPermission, [roleManager]);
            const checkerUser = new PermissionChecker(requestPermission, [roleUser]);
            const checkerMixed = new PermissionChecker(requestPermission, [roleUser, roleManager]);

            expect(checkerManager.hasAccessStrict(content)).toBeTruthy();
            expect(checkerUser.hasAccessStrict(content)).toBeFalsy();
            expect(checkerMixed.hasAccessStrict(content)).toBeTruthy();
        });

        it("partial permission", async () => {
            const role = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Display", ["all"]),
                ContentGenerator.users.permission("Display", ["create"], {type: "disallow", fields: ["description"]}),
            ]));

            const requestPermission = ps.schema.build(ContentGenerator.users.permission("Display", ["create"]));

            const checker = new PermissionChecker(requestPermission, [role]);

            expect(checker.hasAccessStrict(content)).toBeTruthy();
        });

        it("Concurrent Roles - one role allows, one disallow", async () => {
            const role1 = test.createRole(ContentGenerator.users.role([ContentGenerator.users.permission("Content", ["all"])]));
            const role2 = test.createRole(ContentGenerator.users.role([ContentGenerator.users.permission("Content__finance", ["all"], {type: "disallow"})]));
    
            const permission = ps.schema.build(ContentGenerator.users.permission("Content__finance__bills", ["read"]));
    
            const checker = new PermissionChecker(permission, [role1, role2]);
    
            expect(checker.hasAccessStrict(content)).toBeTruthy();
        });

        describe("hasAccessStrict disallow", () => {
            it("Allow all and exclude partial permissions", async () => {
                const role = test.createRole(ContentGenerator.users.role([
                    ContentGenerator.users.permission("Content", ["all"]),
                    ContentGenerator.users.permission("Content__finance", ["all"], {type: "disallow"}),
                    ContentGenerator.users.permission("Content__logistics__tours", ["update"], {type: "disallow"}),
                ]));
        
                const permissionFinanceRead = ps.schema.build(ContentGenerator.users.permission("Content__finance__bills", ["read"]));
                const permissionInsuranceCreate = ps.schema.build(ContentGenerator.users.permission("Content__insurance", ["create"]));
                const permissionLogisticToursUpdate = ps.schema.build(ContentGenerator.users.permission("Content__logistics__tours", ["update"]));
                const permissionLogisticDriverUpdate = ps.schema.build(ContentGenerator.users.permission("Content__logistics__driver", ["update"]));
        
                const checkerFinance = new PermissionChecker(permissionFinanceRead, [role]);
                const checkerInsuranceCreate = new PermissionChecker(permissionInsuranceCreate, [role]);
                const checkerLogisticToursUpdate = new PermissionChecker(permissionLogisticToursUpdate, [role]);
                const checkerLogisticDriverUpdate = new PermissionChecker(permissionLogisticDriverUpdate, [role]);

                expect(checkerFinance.hasAccessStrict(content)).toBeFalsy();
                expect(checkerInsuranceCreate.hasAccessStrict(content)).toBeTruthy();
                expect(checkerLogisticToursUpdate.hasAccessStrict(content)).toBeFalsy();
                expect(checkerLogisticDriverUpdate.hasAccessStrict(content)).toBeTruthy();
            });
        });

        describe("hasAccessStrict filters", () => {
            it("Disallow all but allow content only with a filter", async () => {
                const role = test.createRole(ContentGenerator.users.role([
                    ContentGenerator.users.permission("Content", ["all"]),
                    ContentGenerator.users.permission("Content__finance", ["all"], {type: "disallow"}),
                    ContentGenerator.users.permission("Content__finance__bills", ["read"], {filter: '{"state": {"$eq": "done"}}'}),
                ]));
        
                const permissionFinanceBill = ps.schema.build(ContentGenerator.users.permission("Content__finance__bills", ["read"]));
                const permissionFinanceCosts = ps.schema.build(ContentGenerator.users.permission("Content__finance__costs", ["read"]));
        
                const checkerFinanceBill = new PermissionChecker(permissionFinanceBill, [role]);
                const checkerFinanceCosts = new PermissionChecker(permissionFinanceCosts, [role]);


                expect(checkerFinanceBill.hasAccessStrict({...content, state: "done"})).toBeTruthy();
                expect(checkerFinanceBill.hasAccessStrict({...content, state: "pending"})).toBeFalsy();
                expect(checkerFinanceCosts.hasAccessStrict(content)).toBeFalsy();
            });

            it("Concurent Roles - Both disallow with different filters", async () => {
                const role1 = test.createRole(ContentGenerator.users.role([
                    ContentGenerator.users.permission("Content", ["all"]),
                    ContentGenerator.users.permission("Content__finance__bills", ["read"], {filter: '{"state": {"$in": ["done"]}}', type: "disallow"}),
                ]));
                const role2 = test.createRole(ContentGenerator.users.role([
                    ContentGenerator.users.permission("Content", ["all"]),

                    ContentGenerator.users.permission("Content__finance__bills", ["read"], {filter: '{"state": {"$in": ["pending"]}}', type: "disallow"}),
                ]));
        
                const permissionFinanceBill = ps.schema.build(ContentGenerator.users.permission("Content__finance__bills", ["read"]));
        
                const user1 = new PermissionChecker(permissionFinanceBill, [role1]);
                const user2 = new PermissionChecker(permissionFinanceBill, [role2]);
                const user3 = new PermissionChecker(permissionFinanceBill, [role1, role2]);

                expect(user1.hasAccessStrict({...content, state: "pending"})).toBeTruthy();
                expect(user1.hasAccessStrict({...content, state: "done"})).toBeFalsy();
                
                expect(user2.hasAccessStrict({...content, state: "pending"})).toBeFalsy();
                expect(user2.hasAccessStrict({...content, state: "done"})).toBeTruthy();
                
                expect(user3.hasAccessStrict({...content, state: "pending"})).toBeTruthy();
                expect(user3.hasAccessStrict({...content, state: "done"})).toBeTruthy();
            });

            it("Allows all but disallow content only with a filter", async () => {
                const role = test.createRole(ContentGenerator.users.role([
                    ContentGenerator.users.permission("Content", ["all"]),
                    ContentGenerator.users.permission("Content__finance__bills", ["read"], {type: "disallow", filter: '{"state": {"$eq": "done"}}'}),
                ]));
        
                const permissionFinanceBill = ps.schema.build(ContentGenerator.users.permission("Content__finance__bills", ["read"]));
                const checkerFinanceBill = new PermissionChecker(permissionFinanceBill, [role]);

                expect(checkerFinanceBill.hasAccessStrict({...content, state: "pending"})).toBeTruthy();
                expect(checkerFinanceBill.hasAccessStrict({...content, state: "done"})).toBeFalsy();
            });
        });

        describe("hasAccessStrict fields", () => {
            it("Disallow all but allow content only for a field", async () => {
                const role = test.createRole(ContentGenerator.users.role([
                    ContentGenerator.users.permission("Content", ["all"]),
                    ContentGenerator.users.permission("Content__finance", ["all"], {type: "disallow"}),
                    ContentGenerator.users.permission("Content__finance__bills", ["read"], {fields: ["status", "type"]}),
                ]));
        
                const permissionFinanceBill = ps.schema.build(ContentGenerator.users.permission("Content__finance__bills", ["read"]));
                const permissionFinanceCosts = ps.schema.build(ContentGenerator.users.permission("Content__finance__costs", ["read"]));
        
                const checkerFinanceBill = new PermissionChecker(permissionFinanceBill, [role]);
                const checkerFinanceCosts = new PermissionChecker(permissionFinanceCosts, [role]);

                expect(checkerFinanceBill.hasAccessStrict(content)).toBeTruthy();
                expect(checkerFinanceCosts.hasAccessStrict(content)).toBeFalsy();
            });

            it("Allows all but disallow content only for fields", async () => {
                const role = test.createRole(ContentGenerator.users.role([
                    ContentGenerator.users.permission("Content", ["all"]),
                    ContentGenerator.users.permission("Content__finance__bills", ["read"], {type: "disallow", fields: ["status", "type"]}),
                ]));
        
                const permissionFinanceBill = ps.schema.build(ContentGenerator.users.permission("Content__finance__bills", ["read"]));
                const checkerFinanceBill = new PermissionChecker(permissionFinanceBill, [role]);

                expect(checkerFinanceBill.hasAccessStrict(content)).toBeTruthy();
            });

            it("Allows all but disallow content only for fields with filter", async () => {
                const role = test.createRole(ContentGenerator.users.role([
                    ContentGenerator.users.permission("Content", ["all"]),
                    ContentGenerator.users.permission("Content__finance__bills", ["all"], {type: "disallow", fields: ["status", "type"], filter: '{"status": {"$eq": "done"}}'}),
                ]));
        
                const permissionFinanceBill = ps.schema.build(ContentGenerator.users.permission("Content__finance__bills", ["read"]));
                const checkerFinanceBill = new PermissionChecker(permissionFinanceBill, [role]);

                expect(checkerFinanceBill.hasAccessStrict(content)).toBeTruthy();
            });

            it("Allows all - disallow should be skipped due to other role with higher permission", async () => {
                const role1 = test.createRole(ContentGenerator.users.role([
                    ContentGenerator.users.permission("Special", ["all"], {fields: ["admin"]}),
                ]));
                const role2 = test.createRole(ContentGenerator.users.role([
                    ContentGenerator.users.permission("Content", ["all"]),
                    ContentGenerator.users.permission("Content__finance__bills", ["all"], {type: "disallow", filter: '{"status": {"$eq": "done"}}'}),
                ]));
        
                const permissionFinanceBill = ps.schema.build(ContentGenerator.users.permission("Content__finance__bills", ["read"]));
                const checkerFinanceBill = new PermissionChecker(permissionFinanceBill, [role2, role1]);

                expect(checkerFinanceBill.hasAccessStrict(content)).toBeTruthy();
            });
        });

    });

    describe("getNotPermittedFieldPaths tests", () => {
        const content: IValues = {_hid: "id", type: "bill", status: "done", amount: 12, currency: "€", meta: {date: "today", keywords: "office"}};
        const content2: IValues = {_hid: "id2", type: "bill", status: "pending", amount: 8, currency: "€", meta: {date: "yesterday", keywords: "private"}};

        const billSchema = new Schema("Content__financial__bills").load({
            type: ConfigurationGenerator.fields.fieldString(),
            status: ConfigurationGenerator.fields.fieldString(),
            name: ConfigurationGenerator.fields.fieldString(),
            currency: ConfigurationGenerator.fields.fieldString(),
            amount: ConfigurationGenerator.fields.fieldNumber(),
            
            meta: ConfigurationGenerator.fields.fieldDocument({
                date: ConfigurationGenerator.fields.fieldString(),
                keywords: ConfigurationGenerator.fields.fieldString(),
            }),
        });

        SchemaService.getInstance().setSchemaGeneric(billSchema);

        it("get simple forbidden fields via disallow", async () => {
            const role = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Content", ["all"]),
                ContentGenerator.users.permission("Content__financial__bills", ["read"], {type: "disallow", fields: ["amount", "meta.keywords"]}),
            ]));
            const permission = ps.schema.build(ContentGenerator.users.permission("Content__financial__bills", ["read"]));

            const checker = new PermissionChecker(permission, [role]);
            const paths = checker.getNotPermittedFieldPaths(content);

            expect(paths).toHaveLength(2);
            expect(paths).toEqual([["amount"], ["meta", "keywords"]]);
        });

        it("get all paths when complete forbidden", async () => {
            const role = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Content", ["all"]),
                ContentGenerator.users.permission("Content__financial__bills", ["read"], {type: "disallow"}),
            ]));
            const permission = ps.schema.build(ContentGenerator.users.permission("Content__financial__bills", ["read"]));

            const checker = new PermissionChecker(permission, [role]);
            const paths = checker.getNotPermittedFieldPaths(content);

            expect(paths).toHaveLength(9);
            expect(paths).toEqual([["_hid"], ["type"], ["status"], ["name"], ["currency"], ["amount"], ["meta"], ["meta", "date"], ["meta", "keywords"]]);
        });

        it("disallow all and allow partial fields", async () => {
            const role = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Content", ["all"]),
                ContentGenerator.users.permission("Content__financial__bills", ["read"], {type: "disallow"}),
                ContentGenerator.users.permission("Content__financial__bills", ["read"], {fields: ["amount", "meta.keywords"]}),
            ]));
            const permission = ps.schema.build(ContentGenerator.users.permission("Content__financial__bills", ["read"]));

            const checker = new PermissionChecker(permission, [role]);
            const paths = checker.getNotPermittedFieldPaths(content);

            expect(paths).toHaveLength(6);
            expect(paths).toEqual([["_hid"], ["type"], ["status"], ["name"], ["currency"], ["meta", "date"]]);
        });


        it("forbid fields depending on filter", async () => {
            const role = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Content", ["all"]),
                ContentGenerator.users.permission("Content__financial__bills", ["read"], {type: "disallow", filter: '{"status": {"$eq": "done"}}', fields: ["amount", "meta.keywords"]}),
            ]));
            const permission = ps.schema.build(ContentGenerator.users.permission("Content__financial__bills", ["read"]));

            const checker = new PermissionChecker(permission, [role]);
            const paths = checker.getNotPermittedFieldPaths(content);
            const paths2 = checker.getNotPermittedFieldPaths(content2);

            expect(paths).toHaveLength(2);
            expect(paths).toEqual([["amount"], ["meta", "keywords"]]);
            expect(paths2).toHaveLength(0);
        });

        it("allow fields depending on filter", async () => {
            const role = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Content", ["all"], {type: "disallow"}),
                ContentGenerator.users.permission("Content__financial__bills", ["read"], {filter: '{"status": {"$eq": "done"}}', fields: ["_hid", "type", "status", "name", "currency", "meta.date"]}),
            ]));
            const permission = ps.schema.build(ContentGenerator.users.permission("Content__financial__bills", ["read"]));

            const checker = new PermissionChecker(permission, [role]);
            const paths = checker.getNotPermittedFieldPaths(content);
            const paths2 = checker.getNotPermittedFieldPaths(content2);

            expect(paths).toHaveLength(2);
            expect(paths).toEqual([["amount"], ["meta", "keywords"]]);
            expect(paths2).toHaveLength(9);
        });

        describe("populated content", () => {
            // Generate the schemas
            const childSchema = new Schema("Content__reference__child").load({
                name: ConfigurationGenerator.fields.fieldString(),
                type: ConfigurationGenerator.fields.fieldString(),
            });
            SchemaService.getInstance().setSchemaGeneric(childSchema);

            const parentSchema = new Schema("Content__reference__parent").load({
                name: ConfigurationGenerator.fields.fieldString(),
                child: ConfigurationGenerator.fields.fieldReference({type: "Content__reference__child"}),
            });
            SchemaService.getInstance().setSchemaGeneric(parentSchema);

            // set the value
            const contentParent: IValues = {
                _hid: "parent",
                name: "Parent",
                child: {
                    _hid: "child",
                    name: "Child",
                    type: "teenager",
                }
            };
            
            it("should check populated content", async () => {
                // Create roles
                const role = test.createRole(ContentGenerator.users.role([
                    ContentGenerator.users.permission("Content", ["all"], {type: "allow"}),
                    ContentGenerator.users.permission("Content__reference__child", ["read"], {type: "disallow", fields: ["name"]}),
                ]));
    
                // Create permission to check against
                const permission = ps.schema.build(ContentGenerator.users.permission("Content__reference__parent", ["read"]));
    
                // Do
                const checker = new PermissionChecker(permission, [role]);
                const paths = checker.getNotPermittedFieldPaths(contentParent, {populate: {level: 1}});
    
                expect(paths).toEqual([["child", "name"]]);
            });

            it("keeps bare reference hids without read rights on their type, the tenant included", async () => {
                // Registers the system tenant field in the configuration registry
                // (bootstrap does the same) so the checker can recognise it by hid.
                tenantSystemConfiguration();
                const tenantHid = String(SystemConfigurationService.getInstance().getHid("field", "system", "tenant"));
                const scopedSchema = new Schema("Content__scoped__thing").load({
                    name: ConfigurationGenerator.fields.fieldString(),
                    owner: ConfigurationGenerator.fields.fieldReference({type: "Content__system__users"}),
                    tenant: {
                        ...ConfigurationGenerator.fields.fieldReference({type: "Content__system__tenants"}),
                        _hid: tenantHid,
                        name: "tenant",
                        protected: true,
                    },
                });
                SchemaService.getInstance().setSchemaGeneric(scopedSchema);

                // A plain role: full access to the entity, NO read rights on users or tenants.
                const role = test.createRole(ContentGenerator.users.role([
                    ContentGenerator.users.permission("Content__scoped__thing", ["all"], {type: "allow"}),
                ]));
                const permission = ps.schema.build(ContentGenerator.users.permission("Content__scoped__thing", ["create"]));
                const content: IValues = {
                    _hid: "thing",
                    name: "Thing",
                    owner: "Content__system__users.000000000000000000000001",
                    tenant: "Content__system__tenants.69f12c0100000000000000a0",
                };

                const checker = new PermissionChecker(permission, [role]);
                const paths = checker.getNotPermittedFieldPaths(content);

                // Neither the owner hid (no read on users) nor the request-context tenant is
                // stripped: a bare hid is an address, only a populated record is a read.
                expect(paths).toEqual([]);
            });

            it("should check populated content overall permission", async () => {
                // Create roles
                const role = test.createRole(ContentGenerator.users.role([
                    ContentGenerator.users.permission("Content", ["all"], {type: "allow"}),
                    ContentGenerator.users.permission("Content__reference__child", ["read"], {type: "disallow"}),
                ]));
    
                // Create permission to check against
                const permission = ps.schema.build(ContentGenerator.users.permission("Content__reference__parent", ["read"]));
    
                // Do
                const checker = new PermissionChecker(permission, [role]);
                const paths = checker.getNotPermittedFieldPaths(contentParent, {populate: {level: 1}});
    
                expect(paths).toEqual([["child"]]);
            });
        });


    });

    describe("test applyPermissionsOnContent", () => {
        const content: IValues = {_hid: "id", type: "bill", status: "done", amount: 12, currency: "€", meta: {date: "today", keywords: "office"}};
        const content2: IValues = {_hid: "id2", type: "bill", status: "pending", amount: 8, currency: "€", meta: {date: "yesterday", keywords: "private"}};

        const billSchema = new Schema("Content__financial__bills").load({
            type: ConfigurationGenerator.fields.fieldString(),
            status: ConfigurationGenerator.fields.fieldString(),
            name: ConfigurationGenerator.fields.fieldString(),
            currency: ConfigurationGenerator.fields.fieldString(),
            amount: ConfigurationGenerator.fields.fieldNumber(),
            
            meta: ConfigurationGenerator.fields.fieldDocument({
                date: ConfigurationGenerator.fields.fieldString(),
                keywords: ConfigurationGenerator.fields.fieldString(),
            }),
        });

        SchemaService.getInstance().setSchemaGeneric(billSchema);

        it("get simple content with permissions", async () => {
            const role = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Content", ["all"]),
                ContentGenerator.users.permission("Content__financial__bills", ["read"], {type: "disallow", fields: ["amount", "meta.keywords"]}),
            ]));
            const permission = ps.schema.build(ContentGenerator.users.permission("Content__financial__bills", ["read"]));

            const checker = new PermissionChecker(permission, [role]);
            const newContent = checker.applyPermissionOnContent(content);

            expect(newContent).toEqual({_hid: "id", type: "bill", status: "done", currency: "€", meta: {date: "today"}});
        });


        it("get content with permissions and filters", async () => {
            const role1 = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Content", ["all"]),
                ContentGenerator.users.permission("Content__financial__bills", ["read"], {type: "disallow", fields: ["amount", "meta.keywords"]}),
            ]));
            const role2 = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Content", ["all"]),
                ContentGenerator.users.permission("Content__financial__bills", ["read"], {type: "allow", fields: ["amount", "meta.keywords"], filter: ' {"status": {"$eq": "done"}}'}),
            ]));
            const permission = ps.schema.build(ContentGenerator.users.permission("Content__financial__bills", ["read"]));

            const checker = new PermissionChecker(permission, [role1, role2]);
            const newContent = checker.applyPermissionOnContent(content);
            const newContent2 = checker.applyPermissionOnContent(content2);

            expect(newContent).toEqual(content);
            expect(newContent2).toEqual({_hid: "id2", type: "bill", status: "pending", currency: "€", meta: {date: "yesterday"}});
        });

        it("Concurrent roles - disallow should repeal each other by two roles", async () => {
            const role1 = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Content", ["all"]),
                ContentGenerator.users.permission("Content__financial__bills", ["read"], {type: "disallow", filter: ' {"status": {"$eq": "pending"}}'}),
            ]));
            const role2 = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Content", ["all"]),
                ContentGenerator.users.permission("Content__financial__bills", ["read"], {type: "disallow", filter: ' {"status": {"$eq": "done"}}'}),
            ]));
            const permission = ps.schema.build(ContentGenerator.users.permission("Content__financial__bills", ["read"]));

            const checker = new PermissionChecker(permission, [role1, role2]);
            const newContent = checker.applyPermissionOnContent(content);
            const newContent2 = checker.applyPermissionOnContent(content2);

            expect(newContent).toEqual(content);
            expect(newContent2).toEqual(content2);
        });
    });

    describe("Test getFilter()", () => {
        it("get content with permissions and filters", async () => {
            const role1 = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Content", ["all"]),
                ContentGenerator.users.permission("Content__financial__bills", ["read"], {type: "disallow", fields: ["amount", "meta.keywords"], filter: ' {"status": {"$eq": "done"}}'}),
                ContentGenerator.users.permission("Content__financial__bills", ["read"], {type: "disallow", filter: ' {"status": {"$eq": "pending"}}'}),
            ]));

            const permission = ps.schema.build(ContentGenerator.users.permission("Content__financial__bills", ["read"]));

            const checker = new PermissionChecker(permission, [role1]);
            const filter = checker.getFilter();

            expect(filter).toEqual({fields: {status: {$not: {$eq: "pending"}}}});
        });
       
        it("ignore filters with fields", async () => {
            const role1 = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Content", ["all"]),
                ContentGenerator.users.permission("Content__financial__inquiries", ["read"], {type: "disallow", fields: ["amount", "meta.keywords"], filter: ' {"status": {"$eq": "done"}}'}),
            ]));

            const permission = ps.schema.build(ContentGenerator.users.permission("Content__financial__bills", ["read"]));

            const checker = new PermissionChecker(permission, [role1]);
            const filter = checker.getFilter();

            expect(filter).toEqual({fields: {}});
        });
       
        it("should not use filters when other role has more permission rights", async () => {
            const role1 = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Special", ["all"], {fields: ["admin"]}),
            ]));

            const role2 = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Persona", ["all"]),
                ContentGenerator.users.permission("Persona", ["all"], {type: "disallow", filter: ' {"status": {"$eq": "done"}}'}),
            ]));

            const permission = ps.schema.build(ContentGenerator.users.permission("Persona", ["read"]));

            const checker = new PermissionChecker(permission, [role2, role1]);
            const filter = checker.getFilter();

            expect(filter).toEqual({fields: {}});
        });

        it("should not use filters when other role has more permission rights with other role order", async () => {
            const role1 = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Special", ["all"], {fields: ["admin"]}),
            ]));

            const role2 = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Persona", ["all"]),
                ContentGenerator.users.permission("Persona", ["all"], {type: "disallow", filter: ' {"status": {"$eq": "done"}}'}),
            ]));

            const permission = ps.schema.build(ContentGenerator.users.permission("Persona", ["read"]));

            const checker = new PermissionChecker(permission, [role1, role2]);
            const filter = checker.getFilter();

            expect(filter).toEqual({fields: {}});
        });

        it("should create correct filter when other role has empty permission rights", async () => {
            const role1 = test.createRole(ContentGenerator.users.role([]));

            const role2 = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Persona", ["all"]),
                ContentGenerator.users.permission("Persona", ["all"], {type: "disallow", filter: ' {"status": {"$eq": "done"}}'}),
            ]));

            const permission = ps.schema.build(ContentGenerator.users.permission("Persona", ["read"]));

            const checker = new PermissionChecker(permission, [role1, role2]);
            const filter = checker.getFilter();

            expect(filter).toEqual({fields: {status: {$not: {$eq: "done"}}}});
        });
       
        it("should use overriding permissions with filter", async () => {
            const role2 = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Persona", ["all"]),
                ContentGenerator.users.permission("Persona", ["all"], {type: "disallow", filter: ' {"status": {"$eq": "done"}}'}),
            ]));

            const permission = ps.schema.build(ContentGenerator.users.permission("Persona", ["read"]));

            const checker = new PermissionChecker(permission, [role2]);
            const filter = checker.getFilter();

            expect(filter).toEqual({fields: {status: {$not: {$eq: "done"}}}});
        });

        it("Concurrent Roles - disallow with filter should repeal each other", async () => {
            const role1 = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Persona", ["all"]),
                ContentGenerator.users.permission("Persona", ["all"], {type: "disallow", filter: ' {"status": {"$eq": "done"}}'}),
            ]));

            const role2 = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Persona", ["all"]),
                ContentGenerator.users.permission("Persona", ["all"], {type: "disallow", filter: ' {"status": {"$eq": "pending"}}'}),
            ]));

            const permission = ps.schema.build(ContentGenerator.users.permission("Persona", ["read"]));

            const checker = new PermissionChecker(permission, [role1, role2]);
            const filter = checker.getFilter();

            expect(filter).toEqual({fields: {}});
        });

        it("Concurrent Roles - disallow with filter array should repeal each other", async () => {
            const role1 = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Persona", ["all"]),
                ContentGenerator.users.permission("Persona", ["all"], {type: "disallow", filter: ' {"status": {"$in": ["done", "open"]}}'}),
            ]));

            const role2 = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Persona", ["all"]),
                ContentGenerator.users.permission("Persona", ["all"], {type: "disallow", filter: ' {"status": {"$in": ["pending", "open"]}}'}),
            ]));

            const permission = ps.schema.build(ContentGenerator.users.permission("Persona", ["read"]));

            const checker = new PermissionChecker(permission, [role1, role2]);
            const filter = checker.getFilter();

            expect(filter).toEqual({fields: {status: {"$not": {$in: ["open"]}}}});
        });
    });

    describe("Special grants", () => {
        const flagCheck = (actions: Array<string>) => ps.schema.build(ContentGenerator.users.permission("Special__content__createdFields", actions));
        const otherChecks = () => [
            ps.schema.build(ContentGenerator.users.permission("System", ["read"])),
            ps.schema.build(ContentGenerator.users.permission("App", ["install"])),
            ps.schema.build(ContentGenerator.users.permission("Content__shop__orders", ["create"])),
            ps.schema.build(ContentGenerator.users.permission("System__cloud", ["read"])),
        ];

        it("a non-admin Special grant counts only for its own flag with matching actions", async () => {
            const role = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Special", ["create", "update"], {fields: ["content", "createdFields"]}),
            ]));

            expect(new PermissionChecker(flagCheck(["create"]), [role]).hasAccess()).toBeTruthy();
            expect(new PermissionChecker(flagCheck(["update"]), [role]).hasAccess()).toBeTruthy();
            expect(new PermissionChecker(flagCheck(["delete"]), [role]).hasAccess()).toBeFalsy();
            for (const check of otherChecks()) {
                const checker = new PermissionChecker(check, [role]);
                expect([check.values.schema, checker.hasAccess() === true, checker.hasAccessStrict({_hid: "x"})]).toEqual([check.values.schema, false, false]);
            }
        });

        it("the dotted field shape and a check in the Special shape name the same flag", async () => {
            const role = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Special", ["create"], {fields: ["content.createdFields"]}),
            ]));
            const specialShapeCheck = ps.schema.build(ContentGenerator.users.permission("Special", ["create"], {fields: ["content", "createdFields"]}));

            expect(new PermissionChecker(flagCheck(["create"]), [role]).hasAccess()).toBeTruthy();
            expect(new PermissionChecker(specialShapeCheck, [role]).hasAccess()).toBeTruthy();
            expect(new PermissionChecker(ps.schema.build(ContentGenerator.users.permission("Special__content", ["create"])), [role]).hasAccess()).toBeFalsy();
        });

        it("a disallowed flag stays denied when the role allows it as well, in either order", async () => {
            const allow = ContentGenerator.users.permission("Special", ["create"], {fields: ["content", "createdFields"]});
            const disallow = ContentGenerator.users.permission("Special", ["create"], {type: "disallow", fields: ["content", "createdFields"]});

            for (const entries of [[allow, disallow], [disallow, allow]]) {
                const checker = new PermissionChecker(flagCheck(["create"]), [test.createRole(ContentGenerator.users.role(entries))]);
                expect([checker.hasAccess() === true, checker.hasAccessStrict({_hid: "x"})]).toEqual([false, false]);
            }
        });

        it("a denied flag denies the flag and opens nothing else", async () => {
            const plain = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Content", ["all"]),
            ]));
            const denied = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Special", ["create"], {type: "disallow", fields: ["content", "createdFields"]}),
            ]));

            expect(new PermissionChecker(flagCheck(["create"]), [plain, denied]).hasAccess()).toBeFalsy();
            expect(new PermissionChecker(ps.schema.build(ContentGenerator.users.permission("System", ["read"])), [plain, denied]).hasAccess()).toBeFalsy();
            // The other role's own rights are untouched by the denied flag.
            expect(new PermissionChecker(ps.schema.build(ContentGenerator.users.permission("Content__shop__orders", ["create"])), [plain, denied]).hasAccess()).toBeTruthy();
        });

        it("the flat literal app manifests declare keeps working", async () => {
            const role = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Special__content__createdFields", ["create"]),
            ]));

            expect(new PermissionChecker(flagCheck(["create"]), [role]).hasAccess()).toBeTruthy();
            expect(new PermissionChecker(ps.schema.build(ContentGenerator.users.permission("Content__shop__orders", ["create"])), [role]).hasAccess()).toBeFalsy();
        });

        it("an administrator grant set to disallow makes nobody an administrator", async () => {
            const deniedAdmin = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Special", ["all"], {type: "disallow", fields: ["admin"]}),
            ]));
            const admin = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Special", ["all"], {fields: ["admin"]}),
            ]));

            for (const check of otherChecks()) {
                const checker = new PermissionChecker(check, [deniedAdmin]);
                expect([check.values.schema, checker.hasAccess() === true, checker.hasAccessStrict({_hid: "x"})]).toEqual([check.values.schema, false, false]);
                expect(new PermissionChecker(check, [deniedAdmin, admin]).hasAccessStrict({_hid: "x"})).toBeTruthy();
            }
            expect(ps.isAdministrator([deniedAdmin])).toBe(false);
        });
    });

    describe("anchored grant matching", () => {
        const may = (roles: ReturnType<typeof test.createRole>[], schema: string, action: string): boolean =>
            new PermissionChecker(ps.schema.build(ContentGenerator.users.permission(schema, [action])), roles).hasAccess() === true;
        const grant = (schema: string, actions: Array<string>, params?: Partial<IPermission>) =>
            test.createRole(ContentGenerator.users.role([ContentGenerator.users.permission(schema, actions, params)]));

        it("a grant never covers a sibling that merely begins with its name", () => {
            const role = grant("Content__ordermanagement__calculation", ["all"]);

            expect(may([role], "Content__ordermanagement__calculation", "read")).toBe(true);
            for (const sibling of ["Content__ordermanagement__calculationResult", "Content__ordermanagement__calculationMargin"]) {
                expect([sibling, may([role], sibling, "read"), may([role], sibling, "delete")]).toEqual([sibling, false, false]);
            }
        });

        it("a deny never reaches a sibling either", () => {
            const role = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Content", ["all"]),
                ContentGenerator.users.permission("Content__ordermanagement__order", ["delete"], {type: "disallow"}),
            ]));

            expect(may([role], "Content__ordermanagement__order", "delete")).toBe(false);
            expect(may([role], "Content__ordermanagement__orderPosition", "delete")).toBe(true);
        });

        it("a grant still covers its schema and every schema below it", () => {
            for (const [schema, checked] of [
                ["Content", "Content__ordermanagement__calculationResult"],
                ["Content__ordermanagement", "Content__ordermanagement__calculationResult"],
                ["Content__ordermanagement__calculationResult", "Content__ordermanagement__calculationResult"],
                ["Version", "Version__his__order"],
                ["Comment__his", "Comment__his__order"],
                ["System", "System__cloud"],
            ]) {
                expect([schema, checked, may([grant(schema, ["read"])], checked, "read")]).toEqual([schema, checked, true]);
            }
        });

        it("reads the workflow execute chain by whole segments", () => {
            const trigger = "Workflow__ordermanagement__workflowNewOrderFromInquiry__inquiry-to-order";

            expect(may([grant("Workflow", ["execute"])], trigger, "execute")).toBe(true);
            expect(may([grant("Workflow__ordermanagement", ["execute"])], trigger, "execute")).toBe(true);
            expect(may([grant("Workflow__ordermanagement__workflowNewOrderFromInquiry", ["execute"])], trigger, "execute")).toBe(true);
            expect(may([grant(trigger, ["execute"])], trigger, "execute")).toBe(true);
            expect(may([grant("Workflow__ordermanagement__workflowNewOrder", ["execute"])], trigger, "execute")).toBe(false);
            expect(may([grant(`${trigger}-2`, ["execute"])], trigger, "execute")).toBe(false);
        });

        it("keeps a deliberate pattern working, anchored at segment ends", () => {
            const wildcard = grant("Content__his.*", ["read"]);
            const alternatives = grant("Content__(crm|shop)", ["read"]);

            expect(may([wildcard], "Content__his__order", "read")).toBe(true);
            expect(may([wildcard], "Content__hisGeneral__article", "read")).toBe(true);
            expect(may([wildcard], "Content__ordermanagement__order", "read")).toBe(false);
            expect(may([alternatives], "Content__shop__orders", "read")).toBe(true);
            expect(may([alternatives], "Content__shopping__orders", "read")).toBe(false);
        });

        it("every grant the installation, the app manifests and the stored roles use keeps its intended coverage", () => {
            // [grant schema, checks it covers, checks it must not cover] — the schemas granted by
            // the installation's roles, the herp-apps / his-apps manifests and the local roles.
            const inventory: Array<[string, Array<string>, Array<string>]> = [
                ["Content", ["Content__system__users", "Content__system__assets", "Content__ordermanagement__calculationResult"], ["Version__his__order", "Comment__his__order"]],
                ["Content__system__users", ["Content__system__users"], ["Content__system__userApiKeys", "Content__system__userDevicesLoggedIn"]],
                ["Content__system__assets", ["Content__system__assets"], ["Content__system__users"]],
                ["Content__system__vocabularies", ["Content__system__vocabularies"], ["Content__system__versions"]],
                ["Content__system__comments", ["Content__system__comments"], ["Content__system__users"]],
                ["Content__system", ["Content__system__tenants", "Content__system__roles"], ["Content__shipping__parcels"]],
                ["Content__ordermanagement", ["Content__ordermanagement__calculationResult", "Content__ordermanagement__order", "Content__ordermanagement__orderPosition"], ["Content__masterdata__customers"]],
                ["Content__ordermanagement__complaint", ["Content__ordermanagement__complaint"], ["Content__ordermanagement__order"]],
                ["Content__masterdata", ["Content__masterdata__customers", "Content__masterdata__productVariant"], ["Content__manufacturing__jobs"]],
                ["Content__masterdata__material", ["Content__masterdata__material"], ["Content__masterdata__machine"]],
                ["Content__backup__backupJob", ["Content__backup__backupJob"], ["Content__backup__backupClient"]],
                ["Content__his", ["Content__his__order"], ["Content__hisGeneral__article"]],
                ["Content__shipping", ["Content__shipping__parcels"], ["Content__system__users"]],
                ["Asset", ["Asset"], ["AssetType"]],
                ["AssetType", ["AssetType"], ["Asset"]],
                ["Form", ["Form"], ["FormCollaboration"]],
                ["FormCollaboration", ["FormCollaboration"], ["Form"]],
                ["Field", ["Field", "Field__reference"], ["FieldWidget", "FieldWidgetType"]],
                ["FieldWidget", ["FieldWidget"], ["FieldWidgetType"]],
                ["FieldWidgetType", ["FieldWidgetType"], ["FieldWidget"]],
                ["Layout", ["Layout"], ["LayoutEmbedded"]],
                ["LayoutEmbedded", ["LayoutEmbedded"], ["Layout"]],
                ["Version", ["Version", "Version__his__order"], ["Content__his__order"]],
                ["Comment", ["Comment", "Comment__his__order"], ["Content__system__comments"]],
                ["Workflow", ["Workflow", "Workflow__ordermanagement__workflowNewOrderFromInquiry__inquiry-to-order"], ["WorkflowTask"]],
                ["Workflow__ordermanagement__workflowNewOrderFromInquiry", ["Workflow__ordermanagement__workflowNewOrderFromInquiry__inquiry-to-order"], ["Workflow__ordermanagement__workflowNewOrder"]],
                ["Special__content__createdFields", ["Special__content__createdFields"], ["Content__ordermanagement__order"]],
                ["Entity", ["Entity"], []],
                ["Bundle", ["Bundle"], []],
                ["Menu", ["Menu"], []],
                ["View", ["View"], []],
                ["Display", ["Display"], []],
                ["Dashboard", ["Dashboard"], []],
                ["Timeline", ["Timeline"], []],
                ["Persona", ["Persona"], []],
                ["Notification", ["Notification"], []],
                ["Vocabulary", ["Vocabulary"], []],
                ["App", ["App"], []],
                ["System", ["System", "System__identity", "System__cloud"], []],
            ];

            for (const [schema, covered, uncovered] of inventory) {
                const role = grant(schema, ["all"]);
                const outcome = [...covered, ...uncovered].map((checked) => `${checked}:${may([role], checked, "read")}`);
                expect([schema, outcome]).toEqual([schema, [...covered.map((checked) => `${checked}:true`), ...uncovered.map((checked) => `${checked}:false`)]]);
            }
        });

        it("the installation's User role no longer administers asset types through its asset grant", () => {
            const role = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission("Asset", ["read", "create", "update", "delete"]),
                ContentGenerator.users.permission("AssetType", ["read"]),
                ContentGenerator.users.permission("Form", ["read"]),
                ContentGenerator.users.permission("FormCollaboration", ["all"]),
            ]));

            expect(may([role], "Asset", "delete")).toBe(true);
            expect(may([role], "AssetType", "read")).toBe(true);
            expect(may([role], "AssetType", "create")).toBe(false);
            expect(may([role], "FormCollaboration", "join")).toBe(true);
            expect(may([role], "Form", "update")).toBe(false);
        });
    });

    describe("populated multiple references", () => {
        const holderType = "Content__refm__holder";
        const itemType = "Content__refm__item";
        const secretType = "Content__refm__secret";

        // One reference that may name either type (referenceMultiple) …
        const either = (name: string): IFieldReferenceMultiple => ({
            _hid: new HerpId("Field__referenceMultiple").toString(),
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "referenceMultiple",
            type: "field",
            name,
            label: name,
            references: [{type: itemType}, {type: secretType}],
        });

        beforeAll(() => {
            for (const type of [itemType, secretType]) {
                SchemaService.getInstance().setSchemaGeneric(new Schema(type).load({
                    name: ConfigurationGenerator.fields.fieldString(),
                    note: ConfigurationGenerator.fields.fieldString(),
                }));
            }
            // … and a list of them, modelled like users.roles (a multiple with reference items).
            const items: IFieldMultiple = {
                _hid: new HerpId("Field__multiple").toString(),
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "multiple",
                type: "field",
                name: "items",
                label: "Items",
                items: either("items"),
            };
            SchemaService.getInstance().setSchemaGeneric(new Schema(holderType).load({
                name: ConfigurationGenerator.fields.fieldString(),
                items,
                pick: either("pick"),
            }));
        });

        const holder = (): IValues => ({
            _hid: `${holderType}.1`,
            name: "Holder",
            items: [
                `${itemType}.0`,
                {_hid: `${itemType}.1`, name: "Readable", note: "visible"},
                {_hid: `${secretType}.2`, name: "Unreadable", note: "hidden"},
            ],
            pick: {_hid: `${secretType}.3`, name: "Picked", note: "hidden"},
        });

        // Read rights on the holder and on items (but not their notes), none on the secret type.
        const reader = () => test.createRole(ContentGenerator.users.role([
            ContentGenerator.users.permission(holderType, ["all"]),
            ContentGenerator.users.permission(itemType, ["read"]),
            ContentGenerator.users.permission(itemType, ["read"], {type: "disallow", fields: ["note"]}),
        ]));

        const expectedPaths = [
            ["items", "1", "note"],
            ["items", "2", "name"],
            ["items", "2", "note"],
            ["pick"],
        ];

        it("checks each populated item by its own type with read; an unreadable list item keeps only its hid, an unreadable single value goes", async () => {
            const checker = new PermissionChecker(ps.schema.build(ContentGenerator.users.permission(holderType, ["read"])), [reader()]);

            expect(checker.getNotPermittedFieldPaths(holder())).toEqual(expectedPaths);
        });

        it("shows an unreadable list item as its bare hid, never null, omits an unreadable single value and leaves the input untouched", async () => {
            const checker = new PermissionChecker(ps.schema.build(ContentGenerator.users.permission(holderType, ["read"])), [reader()]);
            const input = holder();
            const before = JSON.parse(JSON.stringify(input));

            // The single referenceMultiple keeps the single-reference rule (MenuResolver hides a
            // menu whose populated link was removed), so `pick` is gone rather than collapsed.
            expect(checker.applyPermissionOnContent(input)).toEqual({
                _hid: `${holderType}.1`,
                name: "Holder",
                items: [`${itemType}.0`, {_hid: `${itemType}.1`, name: "Readable"}, `${secretType}.2`],
            });
            expect(input).toEqual(before);
        });

        it("a write check needs only read rights on the populated items, not the write action", async () => {
            const checker = new PermissionChecker(ps.schema.build(ContentGenerator.users.permission(holderType, ["create"])), [reader()]);

            expect(checker.getNotPermittedFieldPaths(holder())).toEqual(expectedPaths);
        });

        it("judges a populated item whose _hid carries no id by that name, so an unreadable one keeps only its _hid", async () => {
            const checker = new PermissionChecker(ps.schema.build(ContentGenerator.users.permission(holderType, ["read"])), [reader()]);
            const content: IValues = {
                _hid: `${holderType}.1`,
                name: "Holder",
                items: [
                    {_hid: itemType, name: "Readable", note: "hidden"},
                    {_hid: secretType, name: "Unreadable", note: "hidden"},
                    {_hid: "6accc3dd773729725eac7894", name: "Unreadable", note: "hidden"},
                ],
            };

            expect(checker.applyPermissionOnContent(content)).toEqual({
                _hid: `${holderType}.1`,
                name: "Holder",
                items: [{_hid: itemType, name: "Readable"}, secretType, "6accc3dd773729725eac7894"],
            });
        });

        it("bare hids stay without any rights on their types", async () => {
            const role = test.createRole(ContentGenerator.users.role([
                ContentGenerator.users.permission(holderType, ["all"]),
            ]));
            const checker = new PermissionChecker(ps.schema.build(ContentGenerator.users.permission(holderType, ["read"])), [role]);
            const content: IValues = {_hid: `${holderType}.1`, name: "Holder", items: [`${itemType}.0`, `${secretType}.2`], pick: `${secretType}.3`};

            expect(checker.getNotPermittedFieldPaths(content)).toEqual([]);
            expect(checker.applyPermissionOnContent(content)).toEqual(content);
        });
    });

    describe("own actions", () => {
        const me = "Content__system__users.0000000000000000000000aa";
        const other = "Content__system__users.0000000000000000000000bb";
        const users = "Content__system__users";
        const notes = "Content__crm__notes";
        const note = (createdBy: unknown, values: IValues = {_hid: `${notes}.0000000000000000000000cc`}): IValues => ({...values, createdBy});
        const entry = (schema: string, actions: Array<string>, params?: Partial<IPermission>) => ContentGenerator.users.permission(schema, actions, params);
        /** A checker of `actions` on `schema` for the roles, made for `subject` (me unless named; null for nobody). */
        const check = (schema: string, actions: Array<string>, roles: Array<Array<IPermission>>, subject: string | null = me) => new PermissionChecker(
            ps.schema.build(ContentGenerator.users.permission(schema, actions)),
            roles.map((permissions) => test.createRole(ContentGenerator.users.role(permissions))),
            subject === null ? undefined : {userHid: subject},
        );
        /** The entries the installation seeds on its User role next to the rest (see routes/install.ts). */
        const installedUserRole = (): Array<IPermission> => [
            entry("Content", ["all"]),
            entry(users, ["read", "updateOwn"]),
            entry(users, ["create", "delete"], {type: "disallow"}),
        ];

        it("an own grant meets its base action on the user's own records only", () => {
            const checker = check(notes, ["read"], [[entry(notes, ["readOwn"])]]);

            expect(checker.hasAccess()).toBe(true);
            expect(checker.fullAccess).toBeFalsy();
            expect(checker.hasAccessStrict(note(me))).toBe(true);
            expect(checker.hasAccessStrict(note(other))).toBe(false);
            expect(checker.hasAccessStrict({_hid: `${notes}.0000000000000000000000cc`})).toBe(false);
            expect(checker.getFilter()).toEqual({fields: {createdBy: {$eq: me}}});
        });

        it("the owner of a user record is the record itself", () => {
            const checker = check(users, ["update"], [[entry(users, ["updateOwn"])]]);

            expect(checker.hasAccessStrict({_hid: me})).toBe(true);
            expect(checker.hasAccessStrict({_hid: other, createdBy: me})).toBe(false);
            expect(checker.getFilter()).toEqual({fields: {_hid: {$eq: me}}});
        });

        it("compares the owner by its hid in every shape: a hid, a populated user, a HerpId", () => {
            const checker = check(notes, ["read"], [[entry(notes, ["readOwn"])]]);
            const populated = note({_hid: me, realName: "Me"}, {_hid: `${notes}.0000000000000000000000cc`, title: "Mine"});

            expect(checker.hasAccessStrict(note(me))).toBe(true);
            expect(checker.hasAccessStrict(populated)).toBe(true);
            expect(checker.hasAccessStrict(note(new HerpId(me)))).toBe(true);
            expect(checker.hasAccessStrict(note({_hid: other, realName: "Other"}))).toBe(false);
            // A list read populates createdBy before it judges the record: the own record is kept.
            expect(checker.applyPermissionOnContent(populated)).toEqual(populated);
        });

        it("without a user an own grant reaches no record and never widens a broader grant", () => {
            for (const nobody of [null, ""]) {
                const update = check(users, ["update"], [installedUserRole()], nobody);
                expect(update.hasAccess()).toBeFalsy();
                expect(update.hasAccessStrict({_hid: me})).toBe(false);
                expect(update.hasAccessStrict({_hid: other})).toBe(false);

                const read = check(users, ["read"], [installedUserRole()], nobody);
                expect(read.hasAccess()).toBe(true);
                expect(read.fullAccess).toBe(true);

                const ownOnly = check(notes, ["read"], [[entry(notes, ["readOwn"])]], nobody);
                expect(ownOnly.hasAccess()).toBeFalsy();
                expect(ownOnly.hasAccessStrict(note(me))).toBe(false);
            }
        });

        it("the installation's User role reads every user, updates only its own record and creates or deletes none", () => {
            const read = check(users, ["read"], [installedUserRole()]);
            expect(read.hasAccess()).toBe(true);
            expect(read.fullAccess).toBe(true);
            expect(read.hasAccessStrict({_hid: other})).toBe(true);
            expect(read.getFilter()).toEqual({fields: {}});

            const update = check(users, ["update"], [installedUserRole()]);
            expect(update.hasAccess()).toBe(true);
            expect(update.hasAccessStrict({_hid: me})).toBe(true);
            expect(update.hasAccessStrict({_hid: other})).toBe(false);
            expect(update.getFilter()).toEqual({fields: {_hid: {$eq: me}}});

            for (const action of ["create", "delete"]) {
                const write = check(users, [action], [installedUserRole()]);
                expect([action, write.hasAccess() === true, write.hasAccessStrict({_hid: me})]).toEqual([action, false, false]);
            }

            // Every other content type keeps `Content: all`.
            const notesUpdate = check(notes, ["update"], [installedUserRole()]);
            expect(notesUpdate.hasAccess()).toBe(true);
            expect(notesUpdate.fullAccess).toBe(true);
            expect(notesUpdate.hasAccessStrict(note(other))).toBe(true);
            expect(notesUpdate.getFilter()).toEqual({fields: {}});

            // A check of an own action asks for its base action.
            expect(check(users, ["readOwn"], [installedUserRole()]).hasAccessStrict({_hid: other})).toBe(true);
            expect(check(users, ["updateOwn"], [installedUserRole()]).hasAccessStrict({_hid: other})).toBe(false);
        });

        it("an own grant that carries a filter of its own needs both", () => {
            const open = JSON.stringify({state: {$eq: "open"}});
            const checker = check(notes, ["update"], [[entry(notes, ["updateOwn"], {filter: open})]]);

            expect(checker.hasAccessStrict(note(me, {_hid: "x", state: "open"}))).toBe(true);
            expect(checker.hasAccessStrict(note(me, {_hid: "x", state: "done"}))).toBe(false);
            expect(checker.hasAccessStrict(note(other, {_hid: "x", state: "open"}))).toBe(false);
            expect(checker.getFilter()).toEqual({fields: {state: {$eq: "open"}, createdBy: {$eq: me}}});

            // A filter of its own on the owner field is joined, not replaced.
            const notOthers = JSON.stringify({createdBy: {$ne: other}});
            const joined = check(notes, ["update"], [[entry(notes, ["updateOwn"], {filter: notOthers})]]);
            expect(joined.hasAccessStrict(note(me))).toBe(true);
            expect(joined.getFilter()).toEqual({fields: {$and: [{createdBy: {$ne: other}}, {createdBy: {$eq: me}}]}});
        });

        it("an entry with a base action and an own action narrows only the own one", () => {
            const role = [entry(notes, ["read", "updateOwn"])];

            const read = check(notes, ["read"], [role]);
            expect(read.hasAccessStrict(note(other))).toBe(true);
            expect(read.getFilter()).toEqual({fields: {}});

            const update = check(notes, ["update"], [role]);
            expect(update.hasAccessStrict(note(me))).toBe(true);
            expect(update.hasAccessStrict(note(other))).toBe(false);
        });

        it("an own action in a disallow denies nothing", () => {
            const ignored = check(notes, ["read"], [[entry("Content", ["all"]), entry(notes, ["readOwn"], {type: "disallow"})]]);
            expect(ignored.hasAccess()).toBe(true);
            expect(ignored.fullAccess).toBe(true);
            expect(ignored.hasAccessStrict(note(other))).toBe(true);

            // The base action next to it still denies.
            const denied = check(notes, ["read"], [[entry("Content", ["all"]), entry(notes, ["read", "readOwn"], {type: "disallow"})]]);
            expect(denied.hasAccess()).toBeFalsy();
        });

        it("a check of an own action is met by all, by the base action and by the own action", () => {
            expect(check(notes, ["readOwn"], [[entry(notes, ["read"])]]).hasAccessStrict(note(other))).toBe(true);
            expect(check(notes, ["readOwn"], [[entry("Content", ["all"])]]).hasAccess()).toBe(true);
            const own = check(notes, ["readOwn"], [[entry(notes, ["readOwn"])]]);
            expect(own.hasAccessStrict(note(me))).toBe(true);
            expect(own.hasAccessStrict(note(other))).toBe(false);
        });

        it("joins the list conditions of several roles as alternatives", () => {
            const ownRole = [entry(notes, ["readOwn"])];
            const publicRole = [entry(notes, ["read"], {filter: JSON.stringify({state: {$eq: "public"}})})];

            const both = check(notes, ["read"], [ownRole, publicRole]);
            expect(both.getFilter()).toEqual({fields: {$or: [{createdBy: {$eq: me}}, {state: {$eq: "public"}}]}});
            expect(both.hasAccessStrict(note(other, {_hid: "x", state: "public"}))).toBe(true);
            expect(both.hasAccessStrict(note(other, {_hid: "x", state: "draft"}))).toBe(false);

            // A role reading every note leaves the list unfiltered.
            expect(check(notes, ["read"], [ownRole, [entry("Content", ["read"])]]).getFilter()).toEqual({fields: {}});

            // A role reading what its filtered disallow leaves joins with that condition.
            const secretDenied = [entry("Content", ["all"]), entry(notes, ["read"], {type: "disallow", filter: JSON.stringify({state: {$eq: "secret"}})})];
            expect(check(notes, ["read"], [ownRole, secretDenied]).getFilter()).toEqual({fields: {$or: [{createdBy: {$eq: me}}, {state: {$not: {$eq: "secret"}}}]}});
        });

        it("narrows a broader `all` entry, while a broader entry naming the action itself is read last and wins", () => {
            const narrowed = check(notes, ["read"], [[entry("Content__crm", ["all"]), entry(notes, ["readOwn"])]]);
            expect(narrowed.hasAccessStrict(note(other))).toBe(false);
            expect(narrowed.getFilter()).toEqual({fields: {createdBy: {$eq: me}}});

            const widened = check(notes, ["read"], [[entry("Content", ["read"]), entry(notes, ["readOwn"])]]);
            expect(widened.hasAccessStrict(note(other))).toBe(true);
            expect(widened.getFilter()).toEqual({fields: {}});
        });

        it("counts only on content, and never narrows an administrator", () => {
            expect(check("View", ["read"], [[entry("View", ["readOwn"])]]).hasAccess()).toBeFalsy();

            const administrator = check(notes, ["read"], [[entry("Special", ["all"], {fields: ["admin"]}), entry(notes, ["readOwn"])]]);
            expect(administrator.hasAccessStrict(note(other))).toBe(true);
            expect(administrator.getFilter()).toEqual({fields: {}});
        });

        it("an own grant restricted to fields counts as nothing", () => {
            const fieldOnly = check(notes, ["read"], [[entry(notes, ["readOwn"], {fields: ["title"]})]]);
            expect(fieldOnly.hasAccess()).toBeFalsy();
            expect(fieldOnly.hasAccessStrict(note(me))).toBe(false);
            expect(fieldOnly.hasAccessStrict(note(other))).toBe(false);

            const reopened = check(notes, ["read"], [[
                entry(notes, ["read"], {type: "disallow", fields: ["secret"]}),
                entry(notes, ["read"]),
                entry(notes, ["readOwn"], {fields: ["secret"]}),
            ]]);
            expect(reopened.getNotPermittedFieldPaths(note(me, {_hid: "x", secret: 1}))).toEqual([["secret"]]);
        });

        it("a filtered disallow narrows an own grant, whichever entry the role lists first", () => {
            const own = entry(notes, ["readOwn"]);
            const secretDenied = entry(notes, ["read"], {type: "disallow", filter: JSON.stringify({state: {$eq: "secret"}})});

            for (const role of [[own, secretDenied], [secretDenied, own], [entry("Content", ["all"]), own, secretDenied]]) {
                const checker = check(notes, ["read"], [role]);
                expect(checker.hasAccess()).toBe(true);
                expect(checker.fullAccess).toBeFalsy();
                expect(checker.hasAccessStrict(note(me, {_hid: "x", state: "open"}))).toBe(true);
                expect(checker.hasAccessStrict(note(me, {_hid: "x", state: "secret"}))).toBe(false);
                expect(checker.hasAccessStrict(note(other, {_hid: "x", state: "open"}))).toBe(false);
                expect(checker.getFilter()).toEqual({fields: {createdBy: {$eq: me}, state: {$not: {$eq: "secret"}}}});
            }

            // Made for nobody the own grant still reaches no record.
            expect(check(notes, ["read"], [[own, secretDenied]], null).hasAccess()).toBeFalsy();
            expect(check(notes, ["read"], [[own, secretDenied]], null).hasAccessStrict(note(other, {_hid: "x", state: "open"}))).toBe(false);

            // A record filter of an allow is narrowed the same way.
            const openOnly = entry(notes, ["read"], {filter: JSON.stringify({state: {$in: ["open", "secret"]}})});
            const filtered = check(notes, ["read"], [[openOnly, secretDenied]]);
            expect(filtered.hasAccessStrict(note(other, {_hid: "x", state: "open"}))).toBe(true);
            expect(filtered.hasAccessStrict(note(other, {_hid: "x", state: "secret"}))).toBe(false);
            expect(filtered.hasAccessStrict(note(other, {_hid: "x", state: "draft"}))).toBe(false);
        });

        it("a fieldless grant on a more specific schema decides over a broader own grant", () => {
            for (const role of [
                [entry("Content__crm", ["readOwn"]), entry(notes, ["all"])],
                [entry(notes, ["all"]), entry("Content__crm", ["readOwn"])],
                [entry("Content", ["all"]), entry("Content__crm", ["readOwn"]), entry(notes, ["read"])],
                [entry("Content", ["readOwn"]), entry(notes, ["read"])],
            ]) {
                const checker = check(notes, ["read"], [role]);
                expect(checker.hasAccessStrict(note(other))).toBe(true);
                expect(checker.getFilter()).toEqual({fields: {}});
            }

            // On every other type of the bundle the broader own grant decides.
            const tasks = check("Content__crm__tasks", ["read"], [[entry("Content", ["all"]), entry("Content__crm", ["readOwn"]), entry(notes, ["read"])]]);
            expect(tasks.hasAccessStrict(note(other))).toBe(false);
            expect(tasks.hasAccessStrict(note(me))).toBe(true);
        });

        it("a filtered allow that decides a role narrows the list as well", () => {
            const done = JSON.stringify({status: {$eq: "done"}});
            expect(check("Content__financial__bills", ["read"], [[entry("Content", ["all"]), entry("Content__financial__bills", ["read"], {filter: done})]]).getFilter())
                .toEqual({fields: {status: {$eq: "done"}}});
            // Read after it, a broader grant without a filter decides.
            expect(check("Content__financial__bills", ["read"], [[entry("Content__financial__bills", ["read"], {filter: done}), entry("Content", ["read"])]]).getFilter())
                .toEqual({fields: {}});
        });

        it("a role denying the record as a whole masks no field of a record another role grants", () => {
            const denying = [entry("Content", ["all"]), entry("Content__financial__bills", ["read"], {type: "disallow"})];
            const bill: IValues = {_hid: "id", type: "bill", status: "done", amount: 12};

            expect(check("Content__financial__bills", ["read"], [[entry("Content", ["all"])], denying]).getNotPermittedFieldPaths(bill)).toEqual([]);
            expect(check("Content__financial__bills", ["read"], [denying]).getNotPermittedFieldPaths(bill)).toHaveLength(9);

            // A role granting some fields only does not lift the deny: the other fields stay masked.
            const statusOnly = [entry("Content__financial__bills", ["read"], {fields: ["status"]})];
            const masked = check("Content__financial__bills", ["read"], [statusOnly, denying]).getNotPermittedFieldPaths(bill);
            expect(masked).toHaveLength(8);
            expect(masked).not.toContainEqual(["status"]);
            expect(masked).toContainEqual(["amount"]);
        });

        describe("populated references", () => {
            const holderType = "Content__own__holder";
            const itemType = "Content__own__item";

            beforeAll(() => {
                SchemaService.getInstance().setSchemaGeneric(new Schema(itemType).load({
                    title: ConfigurationGenerator.fields.fieldString(),
                }));
                SchemaService.getInstance().setSchemaGeneric(new Schema(holderType).load({
                    name: ConfigurationGenerator.fields.fieldString(),
                    item: ConfigurationGenerator.fields.fieldReference({type: itemType}),
                }));
            });

            const holder = (owner: string): IValues => ({
                _hid: `${holderType}.1`,
                name: "Holder",
                item: {_hid: `${itemType}.2`, title: "Item", createdBy: owner},
            });
            const role = [entry(holderType, ["all"]), entry(itemType, ["readOwn"])];

            it("reads a populated record with the user's own grants, and the records of others not at all", () => {
                const checker = check(holderType, ["read"], [role]);

                expect(checker.applyPermissionOnContent(holder(me))).toEqual(holder(me));
                expect(checker.applyPermissionOnContent(holder(other))).toEqual({_hid: `${holderType}.1`, name: "Holder"});
            });

            it("reads none without a user", () => {
                expect(check(holderType, ["read"], [role], null).applyPermissionOnContent(holder(me))).toEqual({_hid: `${holderType}.1`, name: "Holder"});
            });
        });
    });

    describe("an app acting as the user", () => {
        const app = "App.aa0000000000000000000001";
        const me = "Content__system__users.0000000000000000000000aa";
        const entry = (schema: string, actions: Array<string>, params?: Partial<IPermission>) => ContentGenerator.users.permission(schema, actions, params);
        const adminGrant = () => entry("Special", ["all"], {fields: ["admin"]});
        /** The roles holding these entries, as the app acting for their holder holds them (actingAppRole). */
        const actingRoles = (...roles: Array<Array<IPermission>>): Array<Role> => roles.map((permissions) => actingAppRole(test.createRole(ContentGenerator.users.role(permissions)), app));
        /** The same roles as their holder has them. */
        const ownRoles = (...roles: Array<Array<IPermission>>): Array<Role> => roles.map((permissions) => test.createRole(ContentGenerator.users.role(permissions)));
        const check = (schema: string, actions: Array<string>, roles: Array<Role>) => new PermissionChecker(ps.schema.build(entry(schema, actions)), roles, {userHid: me});
        /** [schema, action, hasAccess, hasAccessStrict] of a check, so a failing row names itself. */
        const verdict = (schema: string, action: string, roles: Array<Role>) => {
            const checker = check(schema, [action], roles);
            return [schema, action, checker.hasAccess() === true, checker.hasAccessStrict({_hid: "x"})];
        };

        it("keeps an administrator's data rights and the configuration reads", () => {
            const roles = actingRoles([adminGrant()]);

            expect(verdict("Content__crm__notes", "create", roles)).toEqual(["Content__crm__notes", "create", true, true]);
            expect(check("Content__crm__notes", ["read"], roles).getFilter()).toEqual({fields: {}});
            const allowed: Array<[string, string]> = [
                ["Asset", "delete"], ["Workflow", "execute"], ["Workflow__his__invoice", "execute"], ["Form", "read"],
                ["FieldWidgetType", "read"], ["LayoutEmbedded", "read"], ["WorkflowTask", "update"],
                ["Content__system__assets", "create"], ["Content__system__vocabularies", "read"], ["Content__system__users", "readOwn"],
            ];
            for (const [schema, action] of allowed) {
                expect(verdict(schema, action, roles)).toEqual([schema, action, true, true]);
            }
            expect(ps.isAdministrator(roles)).toBe(false);
        });

        it("refuses every administrative check the administrator grant covered", () => {
            const roles = actingRoles([adminGrant()]);
            const refused: Array<[string, string]> = [
                ["Form", "update"], ["Workflow", "create"], ["Workflow", "update"],
                ["App", "install"], ["App", "read"], ["App", "task"], ["System", "read"], ["System", "update"],
                ["System__cloud", "manage"], ["System__identity", "manage"], ["Configuration", "reload"], ["SearchIndex", "manage"],
                ["Entity", "create"], ["Bundle", "delete"], ["Menu", "update"], ["Dashboard", "create"], ["Layout", "update"], ["Vocabulary", "manage"],
                ["Content__system__users", "update"], ["Content__system__userApiKeys", "create"], ["Content__system__roles", "create"],
                ["Content__system__userDevicesLoggedIn", "delete"],
                // System content is read-only under delegation (asset records aside).
                ["Content__system__vocabularies", "create"], ["Content__system__vocabularies", "update"], ["Content__system__vocabularies", "delete"],
                ["Content__system__versions", "delete"], ["Content__system__workflowTasks", "update"],
            ];
            for (const [schema, action] of refused) {
                expect(verdict(schema, action, roles)).toEqual([schema, action, false, false]);
            }
            const createdFields = ps.schema.build(entry("Special__content__createdFields", ["create"]));
            expect(new PermissionChecker(createdFields, roles).hasAccessStrict({})).toBe(false);
        });

        it("refuses the createdFields override even when the role holds it explicitly", () => {
            const entries = [entry("Content", ["all"]), entry("Special", ["create"], {fields: ["content", "createdFields"]}), entry("Special__content__createdFields", ["create"])];
            const createdFields = ps.schema.build(entry("Special__content__createdFields", ["create"]));

            expect(new PermissionChecker(createdFields, actingRoles(entries)).hasAccessStrict({})).toBe(false);
            expect(new PermissionChecker(createdFields, ownRoles(entries)).hasAccessStrict({})).toBe(true);
        });

        it("caps broad grants check by check", () => {
            const broad = [entry("System", ["all"]), entry("App", ["all"]), entry(".*", ["all"])];
            const roles = actingRoles(broad);

            expect(verdict("Content__crm__notes", "update", roles)).toEqual(["Content__crm__notes", "update", true, true]);
            expect(verdict("Form", "read", roles)).toEqual(["Form", "read", true, true]);
            expect(verdict("App", "install", roles)).toEqual(["App", "install", false, false]);
            expect(verdict("System", "read", roles)).toEqual(["System", "read", false, false]);
            expect(verdict("Form", "update", roles)).toEqual(["Form", "update", false, false]);
            // The holder's own roles are unchanged.
            expect(verdict("App", "install", ownRoles(broad))).toEqual(["App", "install", true, true]);
        });

        it("still narrows by the role's disallows", () => {
            const roles = actingRoles([entry("Content", ["all"]), entry("Content__finance", ["all"], {type: "disallow"})]);

            expect(verdict("Content__finance__invoice", "read", roles)).toEqual(["Content__finance__invoice", "read", false, false]);
            expect(verdict("Content__crm__notes", "read", roles)).toEqual(["Content__crm__notes", "read", true, true]);
        });

        it("keeps a populated widget type in a field widget the acting administrator reads", () => {
            const widget: IValues = {_hid: "FieldWidget.0000000000000000000000dd", name: "text", widgetType: {_hid: "FieldWidgetType.0000000000000000000000ee", name: "string"}};

            expect(check("FieldWidget", ["read"], actingRoles([adminGrant()])).applyPermissionOnContent(widget)).toEqual(widget);
            // Without a read of the widget types, the populated reference is omitted.
            expect(check("FieldWidget", ["read"], actingRoles([entry("FieldWidget", ["read"])])).applyPermissionOnContent(widget))
                .toEqual({_hid: "FieldWidget.0000000000000000000000dd", name: "text"});
        });
    });

});
