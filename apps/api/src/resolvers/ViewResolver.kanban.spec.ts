import { jest } from "@jest/globals";
import type View from "../system/views/View.js";
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import ContentService from "../system/content/ContentService.js";
import PermissionError from "../system/permissions/PermissionError.js";
import Resolver from "../system/resolver/Resolver.js";
import ValidationError from "../system/schemas/ValidationError.js";
import HerpId from "../system/utils/idProvider/IdProvider.js";
import ViewService from "../system/views/ViewService.js";
import ViewResolver from "./ViewResolver.js";

type LoadedContent = Awaited<ReturnType<ContentService["getByHerpId"]>>;

const COLUMN_FIELD = "Field.6ace01dc1e7551b5ba4a12a6";
const WEIGHT_FIELD = "Field.6ace01ddc96f54dd171e74ce";

/**
 * Moving a kanban card writes the record (ViewResolver.updateViewKanbanCard): the card must be an
 * entry of the view's entity, the move passes the same strict update check a form save does (the
 * role's record filters included), and guarded system entities are administration.
 */
describe("ViewResolver: moving a kanban card", () => {

    const test = new TestSetup();

    beforeAll(async () => {
        await test.beforeAll();
    });

    beforeEach(async () => {
        await test.beforeEach();
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await test.afterEach();
    });

    afterAll(async () => {
        await test.afterAll();
    });

    /** A kanban view on `bundle/entity` whose column is `status` and whose weight is `weight`. */
    function kanbanOn(bundle: string, entity: string): void {
        jest.spyOn(ViewService.getInstance(), "getViewById").mockReturnValue({
            entity: "Entity.6ace01dd9c950bc1480e240d",
            viewType: { kanban: { columns: COLUMN_FIELD, weight: WEIGHT_FIELD } },
        } as unknown as View);
        // The view's entity and bundle are stand-ins; everything else (the caller's roles) resolves as usual.
        const original = Resolver.resolve.bind(Resolver) as (type: string, hid: string) => Promise<unknown>;
        const resolve = (type: string, hid: string): Promise<unknown> => {
            if (type === "Entity") {
                return Promise.resolve({ name: entity, bundle: "Bundle.6ace01dd13dde4c282eb670a", fields: { status: COLUMN_FIELD, weight: WEIGHT_FIELD } });
            }
            return type === "Bundle" ? Promise.resolve({ name: bundle }) : original(type, hid);
        };
        jest.spyOn(Resolver, "resolve").mockImplementation(resolve as unknown as typeof Resolver.resolve);
    }

    function card(hid: string, values: Record<string, unknown>): LoadedContent {
        const stored = { _hid: hid, ...values };
        return { values: stored, cloneValues: () => ({ ...stored }) } as unknown as LoadedContent;
    }

    it("refuses a card that is not an entry of the view's entity, before anything is loaded", async () => {
        kanbanOn("his", "order");
        const load = jest.spyOn(ContentService.getInstance(), "getByHerpId");
        const admin = test.createUser(ContentGenerator.users.user());

        const move = ViewResolver.getInstance().updateViewKanbanCard("View.6ace01dd86be24a29561f3cb", {
            _hid: new HerpId("Content__system__userApiKeys.6ace01dd72b3471f72538858"),
            toColumn: "done",
        }, admin);

        await expect(move).rejects.toBeInstanceOf(ValidationError);
        await expect(move).rejects.toThrow("does not belong to the view");
        expect(load).not.toHaveBeenCalled();
    });

    it("refuses a move the role's record filter does not allow", async () => {
        kanbanOn("his", "order");
        const hid = "Content__his__order.6ace01deefc260ebd5186f0f";
        jest.spyOn(ContentService.getInstance(), "getByHerpId").mockResolvedValue(card(hid, { status: "done", weight: 1 }));
        const openOnly = test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission("Content__his__order", ["all"], { filter: JSON.stringify({ status: { $eq: "open" } }) }),
        ]));

        const move = ViewResolver.getInstance().updateViewKanbanCard("View.6ace01dd86be24a29561f3cb", {
            _hid: new HerpId(hid),
            toColumn: "open",
        }, openOnly);

        await expect(move).rejects.toBeInstanceOf(PermissionError);
    });

    it("leaves moving the records of a guarded system entity to the privileged", async () => {
        kanbanOn("system", "users");
        const hid = "Content__system__users.6ace01de30d9aff8282834cd";
        jest.spyOn(ContentService.getInstance(), "getByHerpId").mockResolvedValue(card(hid, { status: "a", weight: 1 }));
        const writer = test.createUser(ContentGenerator.users.user([ContentGenerator.users.permission("Content", ["all"])]));

        const move = ViewResolver.getInstance().updateViewKanbanCard("View.6ace01dd86be24a29561f3cb", {
            _hid: new HerpId(hid),
            toColumn: "b",
        }, writer);

        await expect(move).rejects.toBeInstanceOf(PermissionError);
    });
});
