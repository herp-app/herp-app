import { jest } from "@jest/globals";
import "../../../test/ConfigurationGenerator.js";
import TimelineService from "./TimelineService.js";
import VersionService from "../versions/VersionService.js";
import CommentService from "../comments/CommentService.js";
import EntityService from "../entities/EntityService.js";
import BundleService from "../bundles/BundleService.js";
import ContentService from "../content/ContentService.js";
import FilterService from "../filters/FilterService.js";

/**
 * @file Unit tests of TimelineService: the merged, paged feed (source selection, plug-in limit and
 * filter, herp-expressions, the cursor) and the count of a timeline's events, which asks each
 * source for its total and loads no entries.
 */

describe("TimelineService.getTimeline", () => {

    afterEach(() => jest.restoreAllMocks());

    it("merges versions and comments newest-first", async () => {
        jest.spyOn(VersionService.getInstance(), "list").mockResolvedValue([
            { _hid: "Content__system__versions.v1", action: "update", createdAt: new Date("2026-05-10T00:00:00Z") },
        ] as any);
        jest.spyOn(CommentService.getInstance(), "list").mockResolvedValue([
            { _hid: "Content__system__comments.c1", body: "hi", createdAt: new Date("2026-05-12T00:00:00Z") },
        ] as any);

        const { entries: feed } = await TimelineService.getInstance().getTimeline("Content__his__order.1", {
            versions: true, comments: true, plugins: [],
        });

        expect(feed.map(e => e.source)).toEqual(["comment", "version"]); // 05-12 before 05-10
        expect(feed[0].hid).toBe("Content__system__comments.c1");
        expect(feed[1].ts).toBe("2026-05-10T00:00:00.000Z");
    });

    it("omits a source that is not requested", async () => {
        const versionMock = jest.spyOn(VersionService.getInstance(), "list").mockResolvedValue([] as any);
        const commentMock = jest.spyOn(CommentService.getInstance(), "list").mockResolvedValue([
            { _hid: "Content__system__comments.c1", body: "hi", createdAt: new Date("2026-05-12T00:00:00Z") },
        ] as any);

        const { entries: feed } = await TimelineService.getInstance().getTimeline("Content__his__order.1", {
            versions: false, comments: true, plugins: [],
        });

        expect(versionMock).not.toHaveBeenCalled();
        expect(commentMock).toHaveBeenCalledWith({ parent: { $eq: "Content__his__order.1" } });
        expect(feed).toHaveLength(1);
        expect(feed[0].source).toBe("comment");
    });

    it("applies a plug-in source's limit and merges its filter with the parent link", async () => {
        jest.spyOn(VersionService.getInstance(), "list").mockResolvedValue([] as unknown as never);
        jest.spyOn(CommentService.getInstance(), "list").mockResolvedValue([] as unknown as never);
        jest.spyOn(EntityService.getInstance(), "getEntityById").mockReturnValue({ bundle: "Bundle.1", name: "order" } as unknown as ReturnType<EntityService["getEntityById"]>);
        jest.spyOn(BundleService.getInstance(), "getBundleById").mockReturnValue({ name: "his" } as unknown as ReturnType<BundleService["getBundleById"]>);
        jest.spyOn(ContentService.getInstance(), "getContentSchemaByName").mockReturnValue({} as unknown as ReturnType<ContentService["getContentSchemaByName"]>);
        // Passthrough filter builder so the merged filter object reaches the assertion verbatim.
        jest.spyOn(FilterService.getInstance(), "getFilterSchema").mockReturnValue({ build: (x: unknown) => x } as unknown as ReturnType<FilterService["getFilterSchema"]>);
        const getMock = jest.spyOn(ContentService.getInstance(), "get").mockResolvedValue({ data: [], length: 0 } as unknown as never);

        await TimelineService.getInstance().getTimeline("Content__his__order.1", {
            versions: false, comments: false,
            plugins: [{
                entity: "Entity.1", parentReferenceField: "parent", datetimeField: "createdAt",
                limit: 5, filter: JSON.stringify({ fields: { status: { $eq: "open" } } }),
            }] as unknown as never,
        });

        expect(getMock).toHaveBeenCalledWith("his", "order", expect.objectContaining({
            filter: { _hid: "", fields: { parent: { $eq: "Content__his__order.1" }, status: { $eq: "open" } } },
            limit: 5,
        }));
    });

    it("resolves a herp-expression in a plug-in filter value before querying", async () => {
        jest.spyOn(VersionService.getInstance(), "list").mockResolvedValue([] as unknown as never);
        jest.spyOn(CommentService.getInstance(), "list").mockResolvedValue([] as unknown as never);
        jest.spyOn(EntityService.getInstance(), "getEntityById").mockReturnValue({ bundle: "Bundle.1", name: "order" } as unknown as ReturnType<EntityService["getEntityById"]>);
        jest.spyOn(BundleService.getInstance(), "getBundleById").mockReturnValue({ name: "his" } as unknown as ReturnType<BundleService["getBundleById"]>);
        jest.spyOn(ContentService.getInstance(), "getContentSchemaByName").mockReturnValue({} as unknown as ReturnType<ContentService["getContentSchemaByName"]>);
        jest.spyOn(FilterService.getInstance(), "getFilterSchema").mockReturnValue({ build: (x: unknown) => x } as unknown as ReturnType<FilterService["getFilterSchema"]>);
        const getMock = jest.spyOn(ContentService.getInstance(), "get").mockResolvedValue({ data: [], length: 0 } as unknown as never);

        await TimelineService.getInstance().getTimeline("Content__his__order.1", {
            versions: false, comments: false,
            plugins: [{
                entity: "Entity.1", parentReferenceField: "parent", datetimeField: "createdAt",
                filter: JSON.stringify({ fields: { deliveryDate: { $gt: "{{date(now-5y)}}" } } }),
            }] as unknown as never,
        });

        const passedFilter = getMock.mock.calls[0][2] as unknown as { filter: { fields: { deliveryDate: { $gt: unknown } } } };
        const gt = passedFilter.filter.fields.deliveryDate.$gt;
        // The raw expression must have been resolved (no longer a `{{…}}` template).
        expect(typeof gt === "string" ? gt.includes("{{") : false).toBe(false);
        expect(gt).toBeDefined();
    });

    it("pages by cursor: returns one page, reports hasMore + nextBefore, and honours `before`", async () => {
        // Six comments, newest first; a pageSize of 3 → one page of 3, more to come.
        const comments = Array.from({ length: 6 }, (_, i) => ({
            _hid: `Content__system__comments.c${i}`,
            body: "hi",
            createdAt: new Date(`2026-05-${String(20 - i).padStart(2, "0")}T00:00:00Z`),
        }));
        const commentMock = jest.spyOn(CommentService.getInstance(), "list").mockResolvedValue(comments as unknown as never);
        jest.spyOn(VersionService.getInstance(), "list").mockResolvedValue([] as unknown as never);

        const page1 = await TimelineService.getInstance().getTimeline("Content__his__order.1", {
            versions: false, comments: true, plugins: [], pageSize: 3,
        });
        expect(page1.entries).toHaveLength(3);
        expect(page1.hasMore).toBe(true);
        expect(page1.nextBefore).toBe("2026-05-18T00:00:00.000Z"); // ts of the 3rd (oldest on page)

        // Load older: `before` is pushed into the built-in query as a Date.
        await TimelineService.getInstance().getTimeline("Content__his__order.1", {
            versions: false, comments: true, plugins: [], pageSize: 3, before: page1.nextBefore,
        });
        expect(commentMock).toHaveBeenLastCalledWith({ parent: { $eq: "Content__his__order.1" }, createdAt: { $lt: new Date(page1.nextBefore!) } });
    });
});

describe("TimelineService.countTimeline", () => {

    afterEach(() => jest.restoreAllMocks());

    const PARENT = "Content__his__order.1";

    /** Mocks the lookups of a plug-in source (entity his/order) and returns the getHids spy. */
    const mockPluginSource = (total: number) => {
        jest.spyOn(EntityService.getInstance(), "getEntityById").mockReturnValue({ bundle: "Bundle.1", name: "order" } as unknown as ReturnType<EntityService["getEntityById"]>);
        jest.spyOn(BundleService.getInstance(), "getBundleById").mockReturnValue({ name: "his" } as unknown as ReturnType<BundleService["getBundleById"]>);
        jest.spyOn(ContentService.getInstance(), "getContentSchemaByName").mockReturnValue({} as unknown as ReturnType<ContentService["getContentSchemaByName"]>);
        // Passthrough filter builder so the merged filter object reaches the assertion verbatim.
        jest.spyOn(FilterService.getInstance(), "getFilterSchema").mockReturnValue({ build: (x: unknown) => x } as unknown as ReturnType<FilterService["getFilterSchema"]>);
        return jest.spyOn(ContentService.getInstance(), "getHids").mockResolvedValue({ data: [], length: total });
    };

    it("sums the totals of versions and comments for the parent, without listing them", async () => {
        const versionList = jest.spyOn(VersionService.getInstance(), "list");
        const commentList = jest.spyOn(CommentService.getInstance(), "list");
        const versionCount = jest.spyOn(VersionService.getInstance(), "count").mockResolvedValue(4);
        const commentCount = jest.spyOn(CommentService.getInstance(), "count").mockResolvedValue(3);

        const count = await TimelineService.getInstance().countTimeline(PARENT, { versions: true, comments: true, plugins: [] });

        expect(count).toBe(7);
        expect(versionCount).toHaveBeenCalledWith({ parent: { $eq: PARENT } });
        expect(commentCount).toHaveBeenCalledWith({ parent: { $eq: PARENT } });
        expect(versionList).not.toHaveBeenCalled();
        expect(commentList).not.toHaveBeenCalled();
    });

    it("omits a source that is not requested and counts 0 without sources", async () => {
        const versionCount = jest.spyOn(VersionService.getInstance(), "count").mockResolvedValue(4);
        const commentCount = jest.spyOn(CommentService.getInstance(), "count").mockResolvedValue(3);

        const onlyComments = await TimelineService.getInstance().countTimeline(PARENT, { versions: false, comments: true, plugins: [] });
        const nothing = await TimelineService.getInstance().countTimeline(PARENT, { versions: false, comments: false, plugins: [] });

        expect([onlyComments, nothing]).toEqual([3, 0]);
        expect(versionCount).not.toHaveBeenCalled();
        expect(commentCount).toHaveBeenCalledTimes(1);
    });

    it("counts a plug-in source by the feed's query (parent link, configured filter, caller scope) without loading documents", async () => {
        const hidsMock = mockPluginSource(12);
        const getMock = jest.spyOn(ContentService.getInstance(), "get");

        const count = await TimelineService.getInstance().countTimeline(PARENT, {
            versions: false, comments: false,
            plugins: [{
                entity: "Entity.1", parentReferenceField: "parent", datetimeField: "createdAt",
                filter: JSON.stringify({ fields: { status: { $eq: "open" } } }),
            }] as unknown as never,
            pluginAccess: { "Entity.1": { scope: { owner: { $eq: "User.1" } }, project: (values) => values } },
            // The page cursor of the feed is no part of the count.
            before: "2026-05-10T00:00:00.000Z",
        });

        expect(count).toBe(12);
        expect(getMock).not.toHaveBeenCalled();
        expect(hidsMock).toHaveBeenCalledWith("his", "order", {
            limit: 1,
            filter: { _hid: "", fields: { $and: [
                { parent: { $eq: PARENT }, status: { $eq: "open" } },
                { owner: { $eq: "User.1" } },
            ] } },
        });
    });

    it("caps a plug-in source at its hard limit and skips an incomplete source", async () => {
        const hidsMock = mockPluginSource(12);

        const count = await TimelineService.getInstance().countTimeline(PARENT, {
            versions: false, comments: false,
            plugins: [
                { entity: "Entity.1", parentReferenceField: "parent", datetimeField: "createdAt", limit: 5 },
                { entity: "Entity.1", parentReferenceField: "parent", datetimeField: "createdAt", limit: 20 },
                { entity: "Entity.1", parentReferenceField: "parent" }, // no datetimeField: skipped
            ] as unknown as never,
        });

        expect(count).toBe(5 + 12);
        expect(hidsMock).toHaveBeenCalledTimes(2);
    });
});
