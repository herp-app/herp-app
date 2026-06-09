import { jest } from "@jest/globals";
import "../../../test/ConfigurationGenerator.js";
import TimelineService from "./TimelineService.js";
import VersionService from "../versions/VersionService.js";
import CommentService from "../comments/CommentService.js";

describe("TimelineService.getTimeline", () => {

    afterEach(() => jest.restoreAllMocks());

    it("merges versions and comments newest-first", async () => {
        jest.spyOn(VersionService.getInstance(), "getHistory").mockResolvedValue([
            { _hid: "Content__system__versions.v1", action: "update", createdAt: new Date("2026-05-10T00:00:00Z") },
        ] as any);
        jest.spyOn(CommentService.getInstance(), "getForParent").mockResolvedValue([
            { _hid: "Content__system__comments.c1", body: "hi", createdAt: new Date("2026-05-12T00:00:00Z") },
        ] as any);

        const feed = await TimelineService.getInstance().getTimeline("Content__his__order.1", {
            versions: true, comments: true, plugins: [],
        });

        expect(feed.map(e => e.source)).toEqual(["comment", "version"]); // 05-12 before 05-10
        expect(feed[0].hid).toBe("Content__system__comments.c1");
        expect(feed[1].ts).toBe("2026-05-10T00:00:00.000Z");
    });

    it("omits a source that is not requested", async () => {
        const versionMock = jest.spyOn(VersionService.getInstance(), "getHistory").mockResolvedValue([] as any);
        const commentMock = jest.spyOn(CommentService.getInstance(), "getForParent").mockResolvedValue([
            { _hid: "Content__system__comments.c1", body: "hi", createdAt: new Date("2026-05-12T00:00:00Z") },
        ] as any);

        const feed = await TimelineService.getInstance().getTimeline("Content__his__order.1", {
            versions: false, comments: true, plugins: [],
        });

        expect(versionMock).not.toHaveBeenCalled();
        expect(commentMock).toHaveBeenCalledWith("Content__his__order.1");
        expect(feed).toHaveLength(1);
        expect(feed[0].source).toBe("comment");
    });
});
