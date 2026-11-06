import { jest } from "@jest/globals";
import type { IValues } from "../system/fields/BaseCollection.js";
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import SocketService from "../api/websocket/SocketService.js";
import SystemConfigurationService from "../system/configurations/SystemConfigurationService.js";
import DisplayService from "../system/displays/DisplayService.js";
import FormService from "../system/forms/FormService.js";
import LayoutService from "../system/layout/LayoutService.js";
import MenuService from "../system/menu/MenuService.js";
import ViewService from "../system/views/ViewService.js";
import WorkflowConfigService from "../system/workflows/WorkflowConfigService.js";
import NodeTypeService from "../system/workflows/engine/NodeTypeService.js";
import HerpId from "../system/utils/idProvider/IdProvider.js";
import ViewResolver from "./ViewResolver.js";

/**
 * @file A view read (ViewResolver.getViewById) expands a menu at every place that names it, up to the
 * view's populate level: the header action "Table View" that is also the parent of the row action
 * "Show" (the email list view: its detail action's parent menu is its header action) keeps its link
 * populated to the view it opens, and a menu that is both a row action and a header action is
 * expanded at both places. Before, a menu was expanded only where the walk met it first, so the
 * header button opened a link without a type ("This menu link does not have a valid component
 * linked"). The header action also keeps its link behind 65 row actions that all name it as
 * their parent (the walk goes level by level, the header is the shallower place), and a menu's
 * workflow arm stays the bare Workflow hid at every place, so a role with Workflow execute but no
 * read keeps its trigger button, whether the menu is named once or twice.
 */

const BUNDLE = "Bundle.6aeb45dfb6de6a9473feee66";
/** The table view the "Table View" menu opens. */
const VIEW_TABLE = "View.6aeb45de44354da3eb7df5b9";
/** The list view under test: row action "Show" (whose parent is "Table View"), header action "Table View". */
const VIEW_LIST = "View.6aeb45de86796bbf132edfac";
/** One menu as a row action and as a header action. */
const VIEW_SIBLING = "View.6aeb45de234d03031edebe21";
const MENU_CONVERSATIONS = "Menu.6aeb45def24ab7574ff386cd";
const MENU_TABLE = "Menu.6aeb45de93598ed540cde0d4";
const MENU_SHOW = "Menu.6aeb45dfb82a11c80503ac10";
const MENU_OPEN = "Menu.6aeb45dfc67d40a1f45b8f11";
const DISPLAY = "Display.6aeb45df2fdb639163db2bf0";
/** 65 row actions "Show", each with the parent "Table View", before the header action "Table View". */
const VIEW_MANY = "View.6aeb572e42155c1c854cc618";
/** A menu that starts a workflow: as a row action only, as a header action only, and as both. */
const MENU_RUN = "Menu.6aeb572e8f4f738c42600cbc";
const VIEW_RUN_ROW = "View.6aeb572fbcf8ff7ab5e509bb";
const VIEW_RUN_HEADER = "View.6aeb572f1a63eb2de05ffa27";
const VIEW_RUN_TWICE = "View.6aeb572f842c9f62202dbffd";

describe("ViewResolver: a menu named at several places of a view", () => {
    const test = new TestSetup();
    let workflowHid = "";

    beforeAll(async () => {
        test.addConfiguration({ _hid: BUNDLE, type: "bundle", name: "conversations", label: "Conversations" });
        test.spy(SocketService.getInstance(), "getNamespace").mockImplementation(() => ({ sendEvent: jest.fn() }));
        await test.beforeAll();
        NodeTypeService.getInstance().init();
        const workflow = await WorkflowConfigService.getInstance().createWorkflow({
            _hid: undefined, type: "workflow", bundle: BUNDLE, name: "summarize", label: "Summarize",
            nodes: [{ id: "trigger", nodeType: "workflow/trigger/menu", config: { key: "summarize" } }], edges: [],
        } as never);
        workflowHid = workflow._hid.toString();

        const users = SystemConfigurationService.getInstance().getHid("entity", "system", "users");
        const email = SystemConfigurationService.getInstance().getHid("field", "system", "userEmail");
        const table = (rowActions: Array<string>) => ({ table: { columns: [{ sortable: true, field: email }], rowActions } });
        const rowMenus = Array.from({ length: 65 }, () => new HerpId("Menu").toString());
        test.configurations.push(
            ...rowMenus.map((hid, index) => ({ _hid: hid, type: "menu", bundle: BUNDLE, name: `show${index}`, label: `Show ${index}`, action: { display: DISPLAY }, parent: MENU_TABLE, hiddenInLeftSidebar: true })),
            { _hid: VIEW_MANY, type: "view", bundle: BUNDLE, name: "conversationsMany", label: "Conversations", entity: users, viewType: table(rowMenus), actions: [MENU_TABLE] },
            { _hid: MENU_RUN, type: "menu", bundle: BUNDLE, name: "summarize", label: "Summarize", action: { workflow: { workflow: workflowHid, trigger: "summarize" } } },
            { _hid: VIEW_RUN_ROW, type: "view", bundle: BUNDLE, name: "runRow", label: "Run", entity: users, viewType: table([MENU_RUN]) },
            { _hid: VIEW_RUN_HEADER, type: "view", bundle: BUNDLE, name: "runHeader", label: "Run", entity: users, viewType: { table: { columns: [{ sortable: true, field: email }] } }, actions: [MENU_RUN] },
            { _hid: VIEW_RUN_TWICE, type: "view", bundle: BUNDLE, name: "runTwice", label: "Run", entity: users, viewType: table([MENU_RUN]), actions: [MENU_RUN] },
            { _hid: DISPLAY, type: "display", bundle: BUNDLE, name: "conversation", label: "Conversation", entity: users },
            { _hid: MENU_CONVERSATIONS, type: "menu", bundle: BUNDLE, name: "conversations", label: "Conversations", action: { link: VIEW_LIST } },
            { _hid: MENU_TABLE, type: "menu", bundle: BUNDLE, name: "tableView", label: "Table View", action: { link: VIEW_TABLE }, parent: MENU_CONVERSATIONS, hiddenInLeftSidebar: true },
            { _hid: MENU_SHOW, type: "menu", bundle: BUNDLE, name: "show", label: "Show", action: { display: DISPLAY }, parent: MENU_TABLE, hiddenInLeftSidebar: true },
            { _hid: MENU_OPEN, type: "menu", bundle: BUNDLE, name: "open", label: "Open the table", action: { link: VIEW_TABLE } },
            { _hid: VIEW_TABLE, type: "view", bundle: BUNDLE, name: "conversationsTable", label: "Conversations", entity: users, viewType: table([MENU_SHOW]), actions: [MENU_CONVERSATIONS] },
            { _hid: VIEW_LIST, type: "view", bundle: BUNDLE, name: "conversationsList", label: "Conversations", entity: users, viewType: table([MENU_SHOW]), actions: [MENU_TABLE] },
            { _hid: VIEW_SIBLING, type: "view", bundle: BUNDLE, name: "conversationsSibling", label: "Conversations", entity: users, viewType: table([MENU_OPEN]), actions: [MENU_OPEN] },
        );

        await LayoutService.getInstance().init();
        await DisplayService.getInstance().init();
        await MenuService.getInstance().init();
        await FormService.getInstance().init();
        await ViewService.getInstance().init();
    });

    afterEach(async () => {
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    const read = async (hid: string): Promise<IValues> => {
        const view = await ViewResolver.getInstance().getViewById(hid, test.createUser(ContentGenerator.users.user()));
        expect(view).toBeDefined();
        return view as IValues;
    };
    const rowActionsOf = (view: IValues): Array<IValues> => ((view.viewType as IValues).table as IValues).rowActions as Array<IValues>;
    const linkOf = (menu: IValues): unknown => (menu.action as IValues).link;

    it("keeps the header action's link populated when the row action's parent is the same menu", async () => {
        const view = await read(VIEW_LIST);
        const [show] = rowActionsOf(view);
        const [header] = view.actions as Array<IValues>;

        // The row action "Show" and its parent "Table View", expanded below it.
        expect(show).toEqual(expect.objectContaining({ _hid: MENU_SHOW, parent: expect.objectContaining({ _hid: MENU_TABLE }) }));
        expect(linkOf(show.parent as IValues)).toEqual(expect.objectContaining({ _hid: VIEW_TABLE, type: "view" }));
        // The header action "Table View" itself: its link is the view it opens, not a bare hid.
        expect(header._hid).toBe(MENU_TABLE);
        expect(linkOf(header)).toEqual(expect.objectContaining({ _hid: VIEW_TABLE, type: "view" }));
        expect(header.parent).toEqual(expect.objectContaining({ _hid: MENU_CONVERSATIONS }));
    });

    it("expands a menu that is a row action and a header action at both places", async () => {
        const view = await read(VIEW_SIBLING);
        const [row] = rowActionsOf(view);
        const [header] = view.actions as Array<IValues>;

        expect(linkOf(row)).toEqual(expect.objectContaining({ _hid: VIEW_TABLE, type: "view" }));
        expect(linkOf(header)).toEqual(expect.objectContaining({ _hid: VIEW_TABLE, type: "view" }));
        expect(header).toEqual(row);
        expect(header).not.toBe(row);
    });

    it("keeps the header action's link populated behind 65 row actions whose parent it is", async () => {
        const view = await read(VIEW_MANY);
        const rows = rowActionsOf(view);
        const [header] = view.actions as Array<IValues>;

        expect(rows).toHaveLength(65);
        expect(header._hid).toBe(MENU_TABLE);
        expect(linkOf(header)).toEqual(expect.objectContaining({ _hid: VIEW_TABLE, type: "view" }));
    });

    it("keeps a menu's workflow a bare hid at every place, so a role that may execute it but not read it keeps the button", async () => {
        const roles = {
            executeOnly: [
                ContentGenerator.users.permission("View", ["read"]),
                ContentGenerator.users.permission("Menu", ["read"]),
                ContentGenerator.users.permission("Workflow", ["execute"]),
                ContentGenerator.users.permission("Content__system__users", ["read"]),
            ],
            withRead: [
                ContentGenerator.users.permission("View", ["read"]),
                ContentGenerator.users.permission("Menu", ["read"]),
                ContentGenerator.users.permission("Workflow", ["execute", "read"]),
                ContentGenerator.users.permission("Content__system__users", ["read"]),
            ],
        };
        const workflowOf = (menu: IValues | undefined): unknown => ((menu?.action as IValues | undefined)?.workflow as IValues | undefined)?.workflow;
        const triggerOf = (menu: IValues | undefined): unknown => ((menu?.action as IValues | undefined)?.workflow as IValues | undefined)?.trigger;
        for (const permissions of Object.values(roles)) {
            const user = test.createUser(ContentGenerator.users.user(permissions));
            const places: Array<IValues | undefined> = [];
            for (const hid of [VIEW_RUN_ROW, VIEW_RUN_HEADER, VIEW_RUN_TWICE]) {
                const view = await ViewResolver.getInstance().getViewById(hid, user) as IValues;
                const table = (view.viewType as IValues).table as IValues;
                places.push(...((table.rowActions as Array<IValues> | undefined) ?? []), ...((view.actions as Array<IValues> | undefined) ?? []));
            }
            // Named once as a row action, once as a header action, twice: four places.
            expect(places).toHaveLength(4);
            for (const menu of places) {
                expect(menu?._hid).toBe(MENU_RUN);
                expect(workflowOf(menu)).toBe(workflowHid);
                expect(triggerOf(menu)).toBe("summarize");
            }
        }
    });
});
