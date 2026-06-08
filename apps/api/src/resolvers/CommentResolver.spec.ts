import { jest } from "@jest/globals";
import ConfigurationGenerator from "../../test/ConfigurationGenerator.js";
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import CommentResolver from "./CommentResolver.js";
import CommentService from "../system/comments/CommentService.js";
import PermissionError from "../system/permissions/PermissionError.js";

void ConfigurationGenerator;

describe("CommentResolver", () => {

    const test = new TestSetup();

    beforeAll(async () => { await test.beforeAll(); });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => { await test.beforeEach(); });
    afterEach(async () => { await test.afterEach(); jest.restoreAllMocks(); });

    const userWith = (schema: string, actions: string[]) =>
        test.createUser(ContentGenerator.users.user([ContentGenerator.users.permission(schema, actions)]));

    it("getComments delegates when Comment[…]:read is granted", async () => {
        const user = userWith("Comment__his__order", ["read"]);
        const mock = jest.spyOn(CommentService.getInstance(), "getForParent").mockResolvedValue([{ body: "hi" }] as any);
        const result = await CommentResolver.getInstance().getComments({ user, parentHid: "Content__his__order.1" });
        expect(mock).toHaveBeenCalledWith("Content__his__order.1");
        expect(result).toEqual([{ body: "hi" }]);
    });

    it("getComments: bundle-level grant covers entities of the bundle", async () => {
        const user = userWith("Comment__his", ["read"]);
        const mock = jest.spyOn(CommentService.getInstance(), "getForParent").mockResolvedValue([] as any);
        await CommentResolver.getInstance().getComments({ user, parentHid: "Content__his__order.1" });
        expect(mock).toHaveBeenCalled();
    });

    it("getComments throws without read", async () => {
        const user = userWith("Comment__his__order", ["create"]);
        await expect(
            CommentResolver.getInstance().getComments({ user, parentHid: "Content__his__order.1" }),
        ).rejects.toBeInstanceOf(PermissionError);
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
