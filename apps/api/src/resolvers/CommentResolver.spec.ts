import { jest } from "@jest/globals";
import ConfigurationGenerator from "../../test/ConfigurationGenerator.js";
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import CommentResolver from "./CommentResolver.js";
import CommentService from "../system/comments/CommentService.js";
import type { IComment } from "../system/comments/CommentService.js";
import PermissionError from "../system/permissions/PermissionError.js";

void ConfigurationGenerator;

describe("CommentResolver", () => {

    const test = new TestSetup();

    beforeAll(async () => { await test.beforeAll(); });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => { await test.beforeEach(); });
    afterEach(async () => { await test.afterEach(); jest.restoreAllMocks(); });

    /** A user with `actions` on the Comment `schema`, who may read the commented orders. */
    const userWith = (schema: string, actions: string[]) =>
        test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission(schema, actions),
            ContentGenerator.users.permission("Content__his__order", ["read"]),
        ]));

    // The list is broad and filterable; permission is enforced per result.
    const orderFilter = { _hid: "", fields: { parent: { $eq: "Content__his__order.1" } } } as any;

    it("list keeps records when Comment[…]:read is granted", async () => {
        const user = userWith("Comment__his__order", ["read"]);
        const mock = jest.spyOn(CommentService.getInstance(), "list")
            .mockResolvedValue([{ parent: "Content__his__order.1", body: "hi" }] as any);
        const result = await CommentResolver.getInstance().list({ user, filter: orderFilter });
        expect(mock).toHaveBeenCalledWith(orderFilter.fields);
        expect(result).toEqual({ data: [{ parent: "Content__his__order.1", body: "hi" }], length: 1 });
    });

    it("list: bundle-level grant covers entities of the bundle", async () => {
        const user = userWith("Comment__his", ["read"]);
        jest.spyOn(CommentService.getInstance(), "list")
            .mockResolvedValue([{ parent: "Content__his__order.1", body: "hi" }] as any);
        const result = await CommentResolver.getInstance().list({ user, filter: orderFilter });
        expect(result.length).toBe(1);
    });

    it("list filters out records the caller can't read", async () => {
        const user = userWith("Comment__his__order", ["create"]); // no read
        jest.spyOn(CommentService.getInstance(), "list")
            .mockResolvedValue([{ parent: "Content__his__order.1", body: "hi" }] as any);
        const result = await CommentResolver.getInstance().list({ user, filter: orderFilter });
        expect(result).toEqual({ data: [], length: 0 });
    });

    it("list leaves out the comments of a record the caller may not read", async () => {
        const user = test.createUser(ContentGenerator.users.user([ContentGenerator.users.permission("Comment__his__order", ["read"])]));
        jest.spyOn(CommentService.getInstance(), "list")
            .mockResolvedValue([{ parent: "Content__his__order.1", body: "hi" }] as Array<IComment>);
        const result = await CommentResolver.getInstance().list({ user, filter: orderFilter });
        expect(result).toEqual({ data: [], length: 0 });
    });

    it("createComment refuses a record the caller may not read", async () => {
        const user = test.createUser(ContentGenerator.users.user([ContentGenerator.users.permission("Comment__his__order", ["create"])]));
        const mock = jest.spyOn(CommentService.getInstance(), "create");
        await expect(
            CommentResolver.getInstance().createComment({ user, parentHid: "Content__his__order.1", body: "new" }),
        ).rejects.toBeInstanceOf(PermissionError);
        expect(mock).not.toHaveBeenCalled();
    });

    it("createComment sets the caller as author", async () => {
        const user = userWith("Comment__his__order", ["create"]);
        const mock = jest.spyOn(CommentService.getInstance(), "create").mockResolvedValue({ body: "new" } as any);
        await CommentResolver.getInstance().createComment({ user, parentHid: "Content__his__order.1", body: "new" });
        const arg = mock.mock.calls[0][0] as any;
        expect(arg.body).toBe("new");
        expect(arg.author).toBe(user._hid.toString());
    });

    it("updateComment allows the author with update permission", async () => {
        const user = userWith("Comment__his__order", ["update"]);
        jest.spyOn(CommentService.getInstance(), "getById").mockResolvedValue({
            parent: "Content__his__order.1", createdBy: user._hid.toString(), body: "old",
        } as any);
        const updateMock = jest.spyOn(CommentService.getInstance(), "update").mockResolvedValue({ body: "edited" } as any);

        await CommentResolver.getInstance().updateComment({ user, id: "Content__system__comments.c1", body: "edited" });
        expect(updateMock).toHaveBeenCalled();
    });

    it("updateComment rejects a non-author even with update permission", async () => {
        const user = userWith("Comment__his__order", ["update"]);
        jest.spyOn(CommentService.getInstance(), "getById").mockResolvedValue({
            parent: "Content__his__order.1", createdBy: "Content__system__users.999", body: "old",
        } as any);

        await expect(
            CommentResolver.getInstance().updateComment({ user, id: "Content__system__comments.c1", body: "x" }),
        ).rejects.toBeInstanceOf(PermissionError);
    });

    it("deleteComment rejects a non-author", async () => {
        const user = userWith("Comment__his__order", ["delete"]);
        jest.spyOn(CommentService.getInstance(), "getById").mockResolvedValue({
            parent: "Content__his__order.1", createdBy: "Content__system__users.999",
        } as any);
        await expect(
            CommentResolver.getInstance().deleteComment({ user, id: "Content__system__comments.c1" }),
        ).rejects.toBeInstanceOf(PermissionError);
    });
});
