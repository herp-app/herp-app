import { jest } from "@jest/globals";
import type { IValues } from "../system/fields/BaseCollection.js";
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import SocketService from "../api/websocket/SocketService.js";
import DisplayService from "../system/displays/DisplayService.js";
import FormService from "../system/forms/FormService.js";
import LayoutService from "../system/layout/LayoutService.js";
import MenuService from "../system/menu/MenuService.js";
import ViewService from "../system/views/ViewService.js";
import HerpId from "../system/utils/idProvider/IdProvider.js";
import { MAX_VALUE_DEPTH } from "../system/utils/valuePaths.js";
import DisplayResolver from "./DisplayResolver.js";
import FormResolver from "./FormResolver.js";
import ViewResolver from "./ViewResolver.js";

/**
 * @file A view, form or display read merges its entity, populated without a level, into its answer
 * under `entity`, one level below the answer's top. No populated record of that entity may sit
 * deeper than MAX_VALUE_DEPTH in the answer, the depth the read mask walks. The case: an entity whose
 * default menu has a chain of 40 parent menus. Before, the chain was cut at depth 32 of the entity,
 * so the answer held a populated menu at depth 33.
 */

/**
 * Whether a value is a populated record: an object with a `_hid`. A block's own value carries a
 * `_hid` too, typed after the block's sub-schema (`Field_block_<hex>_display.<hex>`, one underscore
 * after `Field`), which names no record.
 */
function isRecord(value: IValues): boolean {
    return typeof value._hid === "string" && !/^Field_[^_]/.test(value._hid);
}

/** The deepest place of a populated record below the top of `value` (the top is depth 0). */
function deepestRecord(value: unknown, depth = 0): number {
    if (value === null || typeof value !== "object") {
        return -1;
    }
    const own = depth > 0 && isRecord(value as IValues) ? depth : -1;
    const children = Array.isArray(value) ? value : Object.values(value as IValues);
    return children.reduce<number>((deepest, child) => Math.max(deepest, deepestRecord(child, depth + 1)), own);
}

describe("a view, form or display read merges its entity without a record below MAX_VALUE_DEPTH", () => {
    const test = new TestSetup();
    const bundle = new HerpId("Bundle").toString();
    const entity = new HerpId("Entity").toString();
    const view = new HerpId("View").toString();
    const form = new HerpId("Form").toString();
    const display = new HerpId("Display").toString();
    const menus = Array.from({ length: 40 }, () => new HerpId("Menu").toString());

    /** A system field every content entity carries, as the view's one column. */
    const createdAt = "Field__date.6075958f7f15687dd627c75e";

    beforeAll(async () => {
        for (const configuration of [
            { _hid: bundle, type: "bundle", name: "deepmenus", label: "Deep menus" },
            // Menu 0 is the entity's default menu; each menu's parent is the next one.
            ...menus.map((hid, index) => ({
                _hid: hid, type: "menu", bundle, name: `menu${index}`, label: `Menu ${index}`, action: { display },
                ...(index + 1 < menus.length ? { parent: menus[index + 1] } : {}),
            })),
            { _hid: entity, type: "entity", bundle, name: "deep", label: "Deep", defaultMenu: menus[0], fields: { createdAt } },
            { _hid: view, type: "view", bundle, name: "deepView", label: "Deep", entity, viewType: { table: { columns: [{ sortable: true, field: createdAt }] } } },
            { _hid: form, type: "form", bundle, name: "deepForm", label: "Deep", entity, layouts: [] },
            { _hid: display, type: "display", bundle, name: "deepDisplay", label: "Deep", entity },
        ]) {
            test.addConfiguration(configuration);
        }
        test.spy(SocketService.getInstance(), "getNamespace").mockImplementation(() => ({ sendEvent: jest.fn() }));
        await test.beforeAll();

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

    it("keeps every populated record of the merged entity within MAX_VALUE_DEPTH of the answer", async () => {
        const user = test.createUser(ContentGenerator.users.user());
        const answers = {
            view: await ViewResolver.getInstance().getViewById(view, user) as IValues,
            form: await FormResolver.getInstance().getFormById(form, user) as IValues,
            display: await DisplayResolver.getInstance().getDisplayById(display, user) as IValues,
        };

        for (const answer of Object.values(answers)) {
            // The chain is populated down to the depth: the default menu is at depth 2, menu k at depth k + 2.
            let menu = (answer.entity as IValues).defaultMenu as IValues;
            for (let depth = 2; depth < MAX_VALUE_DEPTH; depth += 1) {
                expect(menu._hid).toBe(menus[depth - 2]);
                menu = menu.parent as IValues;
            }
            expect(deepestRecord(answer)).toBe(MAX_VALUE_DEPTH);
        }
    });
});
