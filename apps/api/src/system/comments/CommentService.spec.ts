import { jest } from "@jest/globals";
// Prime the module graph (see jestPrime / resolver specs).
import "../../../test/ConfigurationGenerator.js";
import CommentService from "./CommentService.js";
import ContentService from "../content/ContentService.js";
import FilterService from "../filters/FilterService.js";

describe("CommentService", () => {

    const built = { _hid: "Content__system__comments.x", values: { body: "stored" } };
    let buildMock: jest.Mock;

    beforeEach(() => {
        buildMock = jest.fn().mockReturnValue(built);
        jest.spyOn(ContentService.getInstance(), "getContentSchemaByName")
            .mockReturnValue({ build: buildMock } as any);
        // getForParent builds a Filter via FilterService — stub it (schema is mocked).
        jest.spyOn(FilterService.getInstance(), "getFilterSchema")
            .mockReturnValue({ build: () => ({}) } as any);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it("create builds comment values and persists them", async () => {
        const createMock = jest.spyOn(ContentService.getInstance(), "create").mockResolvedValue(built as any);

        const result = await CommentService.getInstance().create({
            parentHid: "Content__his__order.1",
            body: "Looks good",
            author: "Content__system__users.7",
            mentions: ["Content__system__users.9"],
            tenant: "Content__system__tenants.T1",
        });

        const values = buildMock.mock.calls[0][0] as any;
        expect(values.parent).toBe("Content__his__order.1");
        expect(values.body).toBe("Looks good");
        expect(values.createdBy).toBe("Content__system__users.7");
        expect(values.mentions).toEqual(["Content__system__users.9"]);
        expect(values.tenant).toBe("Content__system__tenants.T1");
        expect(createMock).toHaveBeenCalledWith(built);
        expect(result).toEqual(built.values);
    });

    it("getForParent reads comments oldest-first", async () => {
        const getMock = jest.spyOn(ContentService.getInstance(), "get").mockResolvedValue({
            data: [{ cloneValues: () => ({ body: "first" }) }, { cloneValues: () => ({ body: "second" }) }],
            length: 2,
        } as any);

        const result = await CommentService.getInstance().getForParent("Content__his__order.1");

        expect(getMock).toHaveBeenCalledWith("system", "comments", expect.objectContaining({ sort: { createdAt: 1 } }));
        expect(result).toEqual([{ body: "first" }, { body: "second" }]);
    });

    it("update merges the edited body onto the existing comment", async () => {
        const existing = { values: { parent: "Content__his__order.1", body: "old", createdBy: "Content__system__users.7" } };
        jest.spyOn(ContentService.getInstance(), "getByNameAndId").mockResolvedValue(existing as any);
        jest.spyOn(ContentService.getInstance(), "update").mockResolvedValue({ values: { body: "new" } } as any);

        await CommentService.getInstance().update("Content__system__comments.x", { body: "new", updatedBy: "Content__system__users.7" });

        const merged = buildMock.mock.calls[0][0] as any;
        expect(merged.parent).toBe("Content__his__order.1");
        expect(merged.body).toBe("new");
        expect(merged.updatedBy).toBe("Content__system__users.7");
    });

    it("remove soft-deletes the comment", async () => {
        const existing = { values: { parent: "Content__his__order.1", body: "old" } };
        jest.spyOn(ContentService.getInstance(), "getByNameAndId").mockResolvedValue(existing as any);
        jest.spyOn(ContentService.getInstance(), "update").mockResolvedValue({ values: { deleted: true } } as any);

        await CommentService.getInstance().remove("Content__system__comments.x", "Content__system__users.7");

        const merged = buildMock.mock.calls[0][0] as any;
        expect(merged.deleted).toBe(true);
        expect(merged.updatedBy).toBe("Content__system__users.7");
    });
});
