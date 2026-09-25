import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import TestSetup from "../../../test/TestSetup.js";
import ContentGenerator from "../../../test/ContentGenerator.js";
import PermissionService from "./PermissionService.js";
import HerpId from "../utils/idProvider/IdProvider.js";
import Schema from "../schemas/Schema.js";
import SchemaService from "../schemas/SchemaService.js";

void ConfigurationGenerator;

/**
 * A bare reference hid needs no read rights on the referenced type: a menu
 * names the workflow it triggers to a role that may execute but not read it
 * (else the trigger button has no target), an order names its customer to a
 * role without customer rights. A populated reference is a read and keeps
 * needing them.
 */
describe("PermissionChecker: bare reference hids", () => {
    const test = new TestSetup();
    beforeAll(async () => { await test.beforeAll(); });
    afterAll(async () => { await test.afterAll(); });

    const WORKFLOW = "Workflow.6aad10cc3eae6720a069796c";
    const menuWithWorkflowArm = (workflow: unknown) => ({
        _hid: new HerpId("Menu").toString(),
        type: "menu",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        name: "createOfferPdf",
        label: "Create offer PDF",
        action: {
            _hid: "Field_block_619f681c87672b759323153f_workflow.6aad10cd4f3fb4263b52ab91",
            workflow: { workflow, trigger: "inquiry-offer-pdf" },
        },
    });

    const readMenuAs = (permissions: Array<{ schema: string; actions: string[] }>, workflow: unknown) => {
        const roles = [test.createRole(ContentGenerator.users.role(
            permissions.map((p) => ContentGenerator.users.permission(p.schema, p.actions)),
        ))];
        const checker = PermissionService.getInstance().permission(
            PermissionService.getInstance().createPermission({ label: "Read a Menu", type: "allow", schema: "Menu", actions: ["read"] }),
            roles,
        );
        return checker.applyPermissionOnContent(menuWithWorkflowArm(workflow)) as { action?: { workflow?: { workflow?: unknown; trigger?: string } } };
    };

    it("keeps the bare workflow hid for a role with execute but no read on workflows", () => {
        const menu = readMenuAs([{ schema: "Menu", actions: ["read"] }, { schema: "Workflow", actions: ["execute"] }], WORKFLOW);
        expect(menu.action?.workflow?.workflow).toBe(WORKFLOW);
        expect(menu.action?.workflow?.trigger).toBe("inquiry-offer-pdf");
    });

    it("still strips a populated workflow for that role", () => {
        const populated = { _hid: WORKFLOW, type: "workflow", name: "workflowCreateOfferPdf", nodes: [] };
        const menu = readMenuAs([{ schema: "Menu", actions: ["read"] }, { schema: "Workflow", actions: ["execute"] }], populated);
        expect(menu.action?.workflow?.workflow).toBeUndefined();
    });

    it("keeps a bare content hid and strips the populated record without read rights on its type", () => {
        const roles = [test.createRole(ContentGenerator.users.role([
            ContentGenerator.users.permission("Content__ordermanagement__order", ["read"]),
        ]))];
        const checker = PermissionService.getInstance().permission(
            PermissionService.getInstance().createPermission({ label: "Read an order", type: "allow", schema: "Content__ordermanagement__order", actions: ["read"] }),
            roles,
        );
        const orderSchema = new Schema("Content__ordermanagement__order").load({
            customer: ConfigurationGenerator.fields.fieldReference({ type: "Content__masterdata__customer" }),
        });
        SchemaService.getInstance().setSchemaGeneric(orderSchema);
        const customer = "Content__masterdata__customer.000000000000000000000001";

        const bare = checker.applyPermissionOnContent({ _hid: "Content__ordermanagement__order.1", customer }) as { customer?: unknown };
        expect(bare.customer).toBe(customer);

        const populated = checker.applyPermissionOnContent({ _hid: "Content__ordermanagement__order.1", customer: { _hid: customer, name: "ACME" } }) as { customer?: unknown };
        expect(populated.customer).toBeUndefined();
    });

    it("keeps a populated workflow for a role that may read workflows", () => {
        const populated = { _hid: WORKFLOW, type: "workflow", name: "workflowCreateOfferPdf", nodes: [] };
        const menu = readMenuAs([{ schema: "Menu", actions: ["read"] }, { schema: "Workflow", actions: ["read", "execute"] }], populated);
        expect(menu.action?.workflow?.workflow).toEqual(populated);
    });
});
