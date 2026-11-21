import { jest } from "@jest/globals";
import type { ITimelinePage, ITimelineSources } from "herp-types";
import type Timeline from "../system/timelines/Timeline.js";
import type { ITimeline } from "../system/timelines/Timeline.js";
import ConfigurationGenerator from "../../test/ConfigurationGenerator.js";
import TestSetup from "../../test/TestSetup.js";
import ContentGenerator from "../../test/ContentGenerator.js";
import TimelineResolver from "./TimelineResolver.js";
import TimelineService from "../system/timelines/TimelineService.js";
import TimelineConfigService from "../system/timelines/TimelineConfigService.js";
import EntityService from "../system/entities/EntityService.js";
import PermissionError from "../system/permissions/PermissionError.js";
import ValidationError from "../system/schemas/ValidationError.js";

/**
 * @file Unit tests of TimelineResolver: the per-source permission filtering of the feed, of the
 * count of its events and of the designer preview, the gate on the timeline's target entity (config reads on read, create or
 * update; the feed on read), the Timeline permission on config CRUD, and what a designer update
 * hands the service. A cleared count or description goes on as null, and any other cleared value
 * is dropped. Without a body the service gets the stored timeline.
 */

void ConfigurationGenerator;

describe("TimelineResolver", () => {

    const test = new TestSetup();

    beforeAll(async () => { await test.beforeAll(); });
    afterAll(async () => { await test.afterAll(); });
    beforeEach(async () => { await test.beforeEach(); });
    afterEach(async () => { await test.afterEach(); jest.restoreAllMocks(); });

    const PARENT = "Content__his__order.5e46457051e6aab371ec6667";
    const EMPTY_PAGE: ITimelinePage = { entries: [], hasMore: false };

    // The feed follows its record (ContentResolver.historyReaderFor): every user here reads the orders.
    const userWith = (schema: string, actions: string[], ...more: Array<[string, string[]]>) =>
        test.createUser(ContentGenerator.users.user([
            ContentGenerator.users.permission(schema, actions),
            ContentGenerator.users.permission("Content__his__order", ["read"]),
            ...more.map(([extraSchema, extraActions]) => ContentGenerator.users.permission(extraSchema, extraActions)),
        ]));

    /** A stored timeline as the config service hands it out (only what the resolver reads). */
    const storedTimeline = (values: Partial<ITimeline>): Timeline =>
        ({ _hid: "Timeline.6a16fadff77f06604de51400", values, cloneValues: () => values }) as unknown as Timeline;

    /** The hid of a real entity the test setup registers: the system users. */
    const usersEntityHid = (): string => EntityService.getInstance().getEntityByName("system", "users")._hid.toString();

    describe("feed", () => {
        const bothSourcesConfig = storedTimeline({ sources: { versions: true, comments: true } });

        it("includes only sources the user may read", async () => {
            jest.spyOn(TimelineConfigService.getInstance(), "getTimelineById").mockReturnValue(bothSourcesConfig);
            const user = userWith("Version__his__order", ["read"]);
            const mock = jest.spyOn(TimelineService.getInstance(), "getTimeline").mockResolvedValue(EMPTY_PAGE);

            await TimelineResolver.getInstance().getTimeline({
                user, timelineId: "Timeline.6a16fadff77f06604de51400", parentHid: PARENT,
            });

            const fetch = mock.mock.calls[0][1];
            expect(fetch.versions).toBe(true);   // Version read granted + source enabled
            expect(fetch.comments).toBe(false);  // Comment read missing
            expect(fetch.plugins).toEqual([]);
        });

        it("drops versions when the user lacks Version read", async () => {
            jest.spyOn(TimelineConfigService.getInstance(), "getTimelineById").mockReturnValue(bothSourcesConfig);
            const user = userWith("Comment__his__order", ["read"]);
            const mock = jest.spyOn(TimelineService.getInstance(), "getTimeline").mockResolvedValue(EMPTY_PAGE);

            await TimelineResolver.getInstance().getTimeline({
                user, timelineId: "Timeline.6a16fadff77f06604de51400", parentHid: PARENT,
            });

            const fetch = mock.mock.calls[0][1];
            expect(fetch.versions).toBe(false);
            expect(fetch.comments).toBe(true);
        });

        it("returns empty when the timeline config does not exist", async () => {
            jest.spyOn(TimelineConfigService.getInstance(), "getTimelineById").mockReturnValue(undefined);
            const user = userWith("Version__his__order", ["read"]);
            const result = await TimelineResolver.getInstance().getTimeline({
                user, timelineId: "Timeline.missing", parentHid: PARENT,
            });
            expect(result.entries).toEqual([]);
            expect(result.hasMore).toBe(false);
        });

        // The timeline config names its target entity in `target`; the gate once read a field
        // `entity` no timeline has, found nothing, and let every caller through.
        it("has no feed for a user who may not read the timeline's target entity", async () => {
            jest.spyOn(TimelineConfigService.getInstance(), "getTimelineById").mockReturnValue(
                storedTimeline({ target: usersEntityHid(), sources: { versions: true, comments: true } }),
            );
            const user = userWith("Version__his__order", ["read"]);
            const mock = jest.spyOn(TimelineService.getInstance(), "getTimeline").mockResolvedValue(EMPTY_PAGE);

            const result = await TimelineResolver.getInstance().getTimeline({
                user, timelineId: "Timeline.6a16fadff77f06604de51400", parentHid: PARENT,
            });

            expect(mock).not.toHaveBeenCalled();
            expect(result).toEqual(EMPTY_PAGE);
        });

        it("serves the feed when the user may read the timeline's target entity", async () => {
            jest.spyOn(TimelineConfigService.getInstance(), "getTimelineById").mockReturnValue(
                storedTimeline({ target: usersEntityHid(), sources: { versions: true, comments: true } }),
            );
            const user = userWith("Version__his__order", ["read"], ["Content__system__users", ["read"]]);
            const mock = jest.spyOn(TimelineService.getInstance(), "getTimeline").mockResolvedValue(EMPTY_PAGE);

            await TimelineResolver.getInstance().getTimeline({
                user, timelineId: "Timeline.6a16fadff77f06604de51400", parentHid: PARENT,
            });

            expect(mock).toHaveBeenCalledTimes(1);
            expect(mock.mock.calls[0][1].versions).toBe(true);
        });

        // The config opens for create/update (structure), the feed stays a read of the records.
        it("has no feed for a user who may only create records of the target entity", async () => {
            jest.spyOn(TimelineConfigService.getInstance(), "getTimelineById").mockReturnValue(
                storedTimeline({ target: usersEntityHid(), sources: { versions: true, comments: true } }),
            );
            const user = userWith("Version__his__order", ["read"], ["Content__system__users", ["create"]]);
            const mock = jest.spyOn(TimelineService.getInstance(), "getTimeline").mockResolvedValue(EMPTY_PAGE);

            const result = await TimelineResolver.getInstance().getTimeline({
                user, timelineId: "Timeline.6a16fadff77f06604de51400", parentHid: PARENT,
            });

            expect(mock).not.toHaveBeenCalled();
            expect(result).toEqual(EMPTY_PAGE);
        });
    });

    describe("count", () => {
        const TIMELINE = "Timeline.6a16fadff77f06604de51400";
        const bothSourcesConfig = storedTimeline({ sources: { versions: true, comments: true } });

        it("counts only the sources the user may read", async () => {
            jest.spyOn(TimelineConfigService.getInstance(), "getTimelineById").mockReturnValue(bothSourcesConfig);
            const user = userWith("Version__his__order", ["read"]);
            const mock = jest.spyOn(TimelineService.getInstance(), "countTimeline").mockResolvedValue(7);

            const count = await TimelineResolver.getInstance().getTimelineCount({ user, timelineId: TIMELINE, parentHid: PARENT });

            expect(count).toBe(7);
            expect(mock.mock.calls[0][0]).toBe(PARENT);
            const fetch = mock.mock.calls[0][1];
            expect(fetch.versions).toBe(true);   // Version read granted + source enabled
            expect(fetch.comments).toBe(false);  // Comment read missing
            expect(fetch.plugins).toEqual([]);
        });

        it("counts 0 when the timeline config does not exist or no parent is given", async () => {
            const user = userWith("Version__his__order", ["read"]);
            const mock = jest.spyOn(TimelineService.getInstance(), "countTimeline").mockResolvedValue(7);

            jest.spyOn(TimelineConfigService.getInstance(), "getTimelineById").mockReturnValue(undefined);
            const missingConfig = await TimelineResolver.getInstance().getTimelineCount({ user, timelineId: "Timeline.missing", parentHid: PARENT });
            jest.spyOn(TimelineConfigService.getInstance(), "getTimelineById").mockReturnValue(bothSourcesConfig);
            const noParent = await TimelineResolver.getInstance().getTimelineCount({ user, timelineId: TIMELINE, parentHid: "" });

            expect([missingConfig, noParent]).toEqual([0, 0]);
            expect(mock).not.toHaveBeenCalled();
        });

        it("counts 0 for a user who may not read the timeline's target entity", async () => {
            jest.spyOn(TimelineConfigService.getInstance(), "getTimelineById").mockReturnValue(
                storedTimeline({ target: usersEntityHid(), sources: { versions: true, comments: true } }),
            );
            const user = userWith("Version__his__order", ["read"]);
            const mock = jest.spyOn(TimelineService.getInstance(), "countTimeline").mockResolvedValue(7);

            const count = await TimelineResolver.getInstance().getTimelineCount({ user, timelineId: TIMELINE, parentHid: PARENT });

            expect(mock).not.toHaveBeenCalled();
            expect(count).toBe(0);
        });
    });

    describe("preview", () => {
        // A complete, schema-valid timeline config (preview validates via the schema); its target
        // is the system users entity.
        const validConfig = (sources: ITimelineSources): ITimeline => ({
            bundle: "Bundle.63a075cd2126653ed166c502",
            name: "previewTimeline",
            label: "Preview",
            target: "Entity.60225caf44a0b4492923d4f3",
            sources,
        }) as ITimeline;

        it("builds a capped feed from an in-flight config (no stored timeline)", async () => {
            const lookup = jest.spyOn(TimelineConfigService.getInstance(), "getTimelineById");
            const user = userWith("Version__his__order", ["read"], ["Content__system__users", ["read"]]);
            const mock = jest.spyOn(TimelineService.getInstance(), "getTimeline").mockResolvedValue(EMPTY_PAGE);

            await TimelineResolver.getInstance().previewTimeline({
                user,
                config: validConfig({ versions: true, comments: true }),
                parentHid: PARENT,
            });

            // The config is passed in, not loaded from the store.
            expect(lookup).not.toHaveBeenCalled();
            const fetch = mock.mock.calls[0][1];
            expect(fetch.versions).toBe(true);          // permission-filtered like the live feed
            expect(fetch.comments).toBe(false);
            expect(fetch.limitPerSource).toBe(2);       // capped for the designer
        });

        it("previews nothing for a target entity the user may not read", async () => {
            const user = userWith("Version__his__order", ["read"]);
            const mock = jest.spyOn(TimelineService.getInstance(), "getTimeline").mockResolvedValue(EMPTY_PAGE);

            const result = await TimelineResolver.getInstance().previewTimeline({
                user, config: validConfig({ versions: true }), parentHid: PARENT,
            });

            expect(mock).not.toHaveBeenCalled();
            expect(result).toEqual([]);
        });

        it("returns empty without a parent", async () => {
            const user = userWith("Version__his__order", ["read"]);
            const result = await TimelineResolver.getInstance().previewTimeline({
                user, config: validConfig({ versions: true }), parentHid: "",
            });
            expect(result).toEqual([]);
        });

        it("rejects an incomplete plug-in source with a ValidationError (400)", async () => {
            const user = userWith("Version__his__order", ["read"]);
            // plug-in missing parentReferenceField / datetimeField
            const incomplete = { plugins: [{ entity: "Entity.60225caf44a0b4492923d4f3" }] } as unknown as ITimelineSources;
            await expect(TimelineResolver.getInstance().previewTimeline({
                user,
                config: validConfig(incomplete),
                parentHid: PARENT,
            })).rejects.toBeInstanceOf(ValidationError);
        });
    });

    describe("config CRUD", () => {
        it("getTimelines requires Timeline read", async () => {
            const user = userWith("Display", ["read"]);
            await expect(TimelineResolver.getInstance().getTimelines(user)).rejects.toBeInstanceOf(PermissionError);
        });

        it("getTimelines delegates when Timeline read is granted", async () => {
            const user = userWith("Timeline", ["read"]);
            jest.spyOn(TimelineConfigService.getInstance(), "getTimelines").mockReturnValue({ data: [], length: 0 });
            const result = await TimelineResolver.getInstance().getTimelines(user);
            expect(result).toEqual([]);
        });

        it("getTimelines leaves out a timeline whose target entity the user may not read", async () => {
            const target = usersEntityHid();
            jest.spyOn(TimelineConfigService.getInstance(), "getTimelines").mockReturnValue({
                data: [storedTimeline({ name: "userTimeline", target })],
                length: 1,
            });

            const denied = await TimelineResolver.getInstance().getTimelines(userWith("Timeline", ["read"]));
            const granted = await TimelineResolver.getInstance().getTimelines(
                userWith("Timeline", ["read"], ["Content__system__users", ["read"]]),
            );

            expect(denied).toEqual([]);
            expect(granted.map((timeline) => timeline.name)).toEqual(["userTimeline"]);
        });

        it("getTimelineById refuses a timeline whose target entity the user may not read", async () => {
            jest.spyOn(TimelineConfigService.getInstance(), "getTimelineById").mockReturnValue(
                storedTimeline({ name: "userTimeline", target: usersEntityHid() }),
            );

            await expect(TimelineResolver.getInstance().getTimelineById(userWith("Timeline", ["read"]), "Timeline.6a16fadff77f06604de51400"))
                .rejects.toBeInstanceOf(PermissionError);
            const granted = await TimelineResolver.getInstance().getTimelineById(
                userWith("Timeline", ["read"], ["Content__system__users", ["read"]]),
                "Timeline.6a16fadff77f06604de51400",
            );
            expect(granted?.name).toBe("userTimeline");
        });

        it("reads the timeline config for a user who may only create or only update target records", async () => {
            jest.spyOn(TimelineConfigService.getInstance(), "getTimelineById").mockReturnValue(
                storedTimeline({ name: "userTimeline", target: usersEntityHid() }),
            );
            jest.spyOn(TimelineConfigService.getInstance(), "getTimelines").mockReturnValue({
                data: [storedTimeline({ name: "userTimeline", target: usersEntityHid() })],
                length: 1,
            });

            for (const action of ["create", "update"]) {
                const user = userWith("Timeline", ["read"], ["Content__system__users", [action]]);
                const byId = await TimelineResolver.getInstance().getTimelineById(user, "Timeline.6a16fadff77f06604de51400");
                const listed = await TimelineResolver.getInstance().getTimelines(user);
                expect([action, byId?.name, listed.map((timeline) => timeline.name)]).toEqual([action, "userTimeline", ["userTimeline"]]);
            }
            await expect(TimelineResolver.getInstance().getTimelineById(
                userWith("Timeline", ["read"], ["Content__system__users", ["delete"]]),
                "Timeline.6a16fadff77f06604de51400",
            )).rejects.toBeInstanceOf(PermissionError);
        });

        it("createTimeline requires Timeline create", async () => {
            const user = userWith("Timeline", ["read"]);
            await expect(
                TimelineResolver.getInstance().createTimeline({ type: "timeline" } as ITimeline, user),
            ).rejects.toBeInstanceOf(PermissionError);
        });

        it("updateTimeline hands a cleared count or description on to the service as null, 0 and a count not sent as they are, and drops any other cleared value", async () => {
            const stored = storedTimeline({
                type: "timeline", name: "userTimeline", label: "Users", description: "Feed of a user", target: usersEntityHid(),
                sources: { comments: true }, pageSize: 20, collapseThreshold: 4, collapseVisibleBefore: 1, collapseVisibleAfter: 1,
            });
            jest.spyOn(TimelineConfigService.getInstance(), "getTimelineById").mockReturnValue(stored);
            const update = jest.spyOn(TimelineConfigService.getInstance(), "updateTimeline").mockResolvedValue(stored);
            const designer = { pageSize: null, collapseThreshold: 0, collapseVisibleAfter: null, description: null, sources: null } as unknown as Partial<ITimeline>;

            await TimelineResolver.getInstance().updateTimeline("Timeline.6a16fadff77f06604de51400", designer, userWith("Timeline", ["update"]));

            const configuration = update.mock.calls[0][1] as unknown as Record<string, unknown>;
            expect([configuration.pageSize, configuration.collapseThreshold, configuration.collapseVisibleBefore, configuration.collapseVisibleAfter]).toEqual([null, 0, 1, null]);
            // The description's writer deletes a cleared one: it travels on as null.
            expect(configuration.description).toBeNull();
            // The sources' writer would keep a cleared value in the yml: the build drops it, and the service keeps the stored one.
            expect("sources" in configuration).toBe(false);
        });

        it("updateTimeline without a body hands the service the stored timeline", async () => {
            const stored = storedTimeline({ type: "timeline", name: "userTimeline", label: "Users", target: usersEntityHid(), pageSize: 20 });
            jest.spyOn(TimelineConfigService.getInstance(), "getTimelineById").mockReturnValue(stored);
            const update = jest.spyOn(TimelineConfigService.getInstance(), "updateTimeline").mockResolvedValue(stored);

            // A PUT without a body, or with a JSON null, reaches the resolver as undefined or null.
            for (const body of [undefined, null]) {
                await TimelineResolver.getInstance().updateTimeline("Timeline.6a16fadff77f06604de51400", body as unknown as Partial<ITimeline>, userWith("Timeline", ["update"]));
            }

            const pageSizes = update.mock.calls.map(([, configuration]) => (configuration as unknown as Record<string, unknown>).pageSize);
            expect(pageSizes).toEqual([20, 20]);
        });
    });
});
