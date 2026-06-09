import { jest } from "@jest/globals";
import ConfigurationGenerator from "../../test/ConfigurationGenerator.js";
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import TimelineResolver from "./TimelineResolver.js";
import TimelineService from "../system/timelines/TimelineService.js";
import TimelineConfigService from "../system/timelines/TimelineConfigService.js";
import PermissionError from "../system/permissions/PermissionError.js";

void ConfigurationGenerator;

describe("TimelineResolver", () => {

    const test = new TestSetup();

    beforeAll(async () => { await test.beforeAll(); });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => { await test.beforeEach(); });
    afterEach(async () => { await test.afterEach(); jest.restoreAllMocks(); });

    const userWith = (schema: string, actions: string[]) =>
        test.createUser(ContentGenerator.users.user([ContentGenerator.users.permission(schema, actions)]));

    describe("feed", () => {
        const bothSourcesConfig = { values: { sources: { versions: true, comments: true } } };

        it("includes only sources the user may read", async () => {
            jest.spyOn(TimelineConfigService.getInstance(), "getTimelineById").mockReturnValue(bothSourcesConfig as any);
            const user = userWith("Version__his__order", ["read"]);
            const mock = jest.spyOn(TimelineService.getInstance(), "getTimeline").mockResolvedValue([] as any);

            await TimelineResolver.getInstance().getTimeline({
                user, timelineId: "Timeline.6a16fadff77f06604de51400", parentHid: "Content__his__order.5e46457051e6aab371ec6667",
            });

            const fetch = mock.mock.calls[0][1] as any;
            expect(fetch.versions).toBe(true);   // Version read granted + source enabled
            expect(fetch.comments).toBe(false);  // Comment read missing
            expect(fetch.plugins).toEqual([]);
        });

        it("drops versions when the user lacks Version read", async () => {
            jest.spyOn(TimelineConfigService.getInstance(), "getTimelineById").mockReturnValue(bothSourcesConfig as any);
            const user = userWith("Comment__his__order", ["read"]);
            const mock = jest.spyOn(TimelineService.getInstance(), "getTimeline").mockResolvedValue([] as any);

            await TimelineResolver.getInstance().getTimeline({
                user, timelineId: "Timeline.6a16fadff77f06604de51400", parentHid: "Content__his__order.5e46457051e6aab371ec6667",
            });

            const fetch = mock.mock.calls[0][1] as any;
            expect(fetch.versions).toBe(false);
            expect(fetch.comments).toBe(true);
        });

        it("returns empty when the timeline config does not exist", async () => {
            jest.spyOn(TimelineConfigService.getInstance(), "getTimelineById").mockReturnValue(undefined as any);
            const user = userWith("Version__his__order", ["read"]);
            const result = await TimelineResolver.getInstance().getTimeline({
                user, timelineId: "Timeline.missing", parentHid: "Content__his__order.5e46457051e6aab371ec6667",
            });
            expect(result).toEqual([]);
        });
    });

    describe("config CRUD", () => {
        it("getTimelines requires Timeline read", async () => {
            const user = userWith("Display", ["read"]);
            await expect(TimelineResolver.getInstance().getTimelines(user)).rejects.toBeInstanceOf(PermissionError);
        });

        it("getTimelines delegates when Timeline read is granted", async () => {
            const user = userWith("Timeline", ["read"]);
            jest.spyOn(TimelineConfigService.getInstance(), "getTimelines").mockReturnValue({ data: [], length: 0 } as any);
            const result = await TimelineResolver.getInstance().getTimelines(user);
            expect(result).toEqual([]);
        });

        it("createTimeline requires Timeline create", async () => {
            const user = userWith("Timeline", ["read"]);
            await expect(
                TimelineResolver.getInstance().createTimeline({ type: "timeline" } as any, user),
            ).rejects.toBeInstanceOf(PermissionError);
        });
    });
});
