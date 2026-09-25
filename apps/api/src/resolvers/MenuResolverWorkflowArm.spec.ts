import { jest } from "@jest/globals";
import type { IMenu } from "../system/menu/Menu.js";
import ConfigurationGenerator from "../../test/ConfigurationGenerator.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import TestSetup from "../../test/TestSetup.js";
import SocketService from "../api/websocket/SocketService.js";
import MenuResolver from "./MenuResolver.js";
import MenuService from "../system/menu/MenuService.js";
import WorkflowConfigService from "../system/workflows/WorkflowConfigService.js";
import NodeTypeService from "../system/workflows/engine/NodeTypeService.js";
import HerpId from "../system/utils/idProvider/IdProvider.js";

/**
 * A menu's workflow arm reaches the client as a bare hid plus trigger key.
 * The button asks `trigger-info` itself (gated by `execute`), so a role that
 * may execute but not read the workflow must still get the hid — a populated
 * workflow would be stripped by the permission filter and the button dead.
 */
describe("MenuResolver: workflow arm for execute-only roles", () => {
    const test = new TestSetup();
    const bundle = ConfigurationGenerator.bundles.bundle({ name: "sales" });
    let workflowHid: string;
    let menu: IMenu;

    beforeAll(async () => {
        test.addConfiguration(bundle);
        test.spy(SocketService.getInstance(), "getNamespace").mockImplementation(() => ({ sendEvent: jest.fn() }));
        await test.beforeAll();
        NodeTypeService.getInstance().init();

        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined,
            type: "workflow",
            bundle: bundle._hid.toString(),
            name: "createOfferPdf",
            label: "Create offer PDF",
            nodes: [{ id: "trigger", nodeType: "workflow/trigger/menu", config: { key: "inquiry-offer-pdf" } }],
            edges: [],
        } as never);
        workflowHid = workflow._hid.toString();

        menu = {
            _hid: new HerpId("Menu").toString(),
            type: "menu",
            bundle: bundle._hid.toString(),
            name: "createOfferPdf",
            label: "Create offer PDF",
            action: { workflow: { workflow: workflowHid, trigger: "inquiry-offer-pdf" } } as IMenu["action"],
        };
        await MenuService.getInstance().createMenu(menu);
    });
    afterAll(async () => { await test.afterAll(); });

    it("keeps the workflow hid and trigger key for a role with execute but no read", async () => {
        const user = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Menu", ["read"]),
            ContentGenerator.users.permission("Workflow", ["execute"]),
        ]));
        const result = await MenuResolver.getInstance().getMenuById(menu._hid.toString(), user) as { action?: { workflow?: { workflow?: unknown; trigger?: string } } };
        expect(result.action?.workflow?.workflow).toBe(workflowHid);
        expect(result.action?.workflow?.trigger).toBe("inquiry-offer-pdf");

        const listed = (await MenuResolver.getInstance().getMenus({ user })).data
            .find((item) => String(item._hid) === menu._hid.toString()) as typeof result | undefined;
        expect(listed?.action?.workflow?.workflow).toBe(workflowHid);
    });
});
