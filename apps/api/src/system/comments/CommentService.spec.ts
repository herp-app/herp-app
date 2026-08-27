import { jest } from "@jest/globals";
// Prime the module graph (see jestPrime / resolver specs).
import "../../../test/ConfigurationGenerator.js";
import CommentService from "./CommentService.js";
import ContentService from "../content/ContentService.js";
import EventLogService from "../eventLogs/EventLogService.js";
import FilterService from "../filters/FilterService.js";

type ContentMock = Awaited<ReturnType<ContentService["create"]>>;
type SchemaMock = ReturnType<ContentService["getContentSchemaByName"]>;
type FilterSchemaMock = ReturnType<FilterService["getFilterSchema"]>;
type EmittedEvent = Parameters<EventLogService["emit"]>[0];

/** Content-like mock: values plus the hid/clone surface the service reads. */
const contentMock = (hid: string, values: Record<string, unknown>) => ({
    _hid: hid,
    values,
    cloneValues: () => ({ ...values }),
}) as unknown as ContentMock;

describe("CommentService", () => {

    const built = contentMock("Content__system__comments.x", { body: "stored" });
    let buildMock: jest.Mock;
    let emitMock: jest.SpiedFunction<EventLogService["emit"]>;

    const contentEvents = (): EmittedEvent[] =>
        emitMock.mock.calls.map(([event]) => event).filter((event) => event.source[0] === "content");

    beforeEach(() => {
        buildMock = jest.fn().mockReturnValue(built);
        jest.spyOn(ContentService.getInstance(), "getContentSchemaByName")
            .mockReturnValue({ build: buildMock } as unknown as SchemaMock);
        // list builds a Filter via FilterService — stub it (schema is mocked).
        jest.spyOn(FilterService.getInstance(), "getFilterSchema")
            .mockReturnValue({ build: () => ({}) } as unknown as FilterSchemaMock);
        emitMock = jest.spyOn(EventLogService.getInstance(), "emit").mockImplementation(() => undefined);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it("create builds comment values and persists them", async () => {
        const createMock = jest.spyOn(ContentService.getInstance(), "create").mockResolvedValue(built);

        const result = await CommentService.getInstance().create({
            parentHid: "Content__his__order.1",
            body: "Looks good",
            author: "Content__system__users.7",
            mentions: ["Content__system__users.9"],
            tenant: "Content__system__tenants.T1",
        });

        const values = buildMock.mock.calls[0][0] as Record<string, unknown>;
        expect(values.parent).toBe("Content__his__order.1");
        expect(values.body).toBe("Looks good");
        expect(values.createdBy).toBe("Content__system__users.7");
        expect(values.mentions).toEqual(["Content__system__users.9"]);
        expect(values.tenant).toBe("Content__system__tenants.T1");
        expect(createMock).toHaveBeenCalledWith(built);
        expect(result).toEqual(built.values);
    });

    it("create emits exactly one content event in the resolver payload shape", async () => {
        jest.spyOn(ContentService.getInstance(), "create").mockResolvedValue(built);

        await CommentService.getInstance().create({
            parentHid: "Content__his__order.1",
            body: "Looks good",
            author: "Content__system__users.7",
            tenant: "Content__system__tenants.T1",
        });

        const events = contentEvents();
        expect(events).toHaveLength(1);
        expect(events[0]).toEqual({
            source: ["content", "system", "comments", "Content__system__comments.x"],
            action: "create",
            name: "content:create",
            payload: {
                content: "Content__system__comments.x",
                data: {
                    after: { body: "stored" },
                    actor: "Content__system__users.7",
                    tenant: "Content__system__tenants.T1",
                },
            },
        });
    });

    it("create still emits the timeline refresh for the parent", async () => {
        jest.spyOn(ContentService.getInstance(), "create").mockResolvedValue(built);

        await CommentService.getInstance().create({
            parentHid: "Content__his__order.1",
            body: "Looks good",
            author: "Content__system__users.7",
        });

        expect(emitMock).toHaveBeenCalledWith({
            source: ["timeline", "Content__his__order.1"],
            action: "refresh",
            name: "timeline:refresh",
            payload: { content: "Content__his__order.1" },
        });
    });

    it("list reads comments oldest-first", async () => {
        const getMock = jest.spyOn(ContentService.getInstance(), "get").mockResolvedValue({
            data: [
                contentMock("Content__system__comments.1", { body: "first" }),
                contentMock("Content__system__comments.2", { body: "second" }),
            ],
            length: 2,
        } as unknown as Awaited<ReturnType<ContentService["get"]>>);

        const result = await CommentService.getInstance().list({ parent: { $eq: "Content__his__order.1" } });

        expect(getMock).toHaveBeenCalledWith("system", "comments", expect.objectContaining({ sort: { createdAt: 1 } }));
        expect(result).toEqual([{ body: "first" }, { body: "second" }]);
    });

    it("update merges the edited body onto the existing comment", async () => {
        const existing = contentMock("Content__system__comments.x", {
            parent: "Content__his__order.1", body: "old", createdBy: "Content__system__users.7",
        });
        jest.spyOn(ContentService.getInstance(), "getByNameAndId").mockResolvedValue(existing);
        jest.spyOn(ContentService.getInstance(), "update")
            .mockResolvedValue(contentMock("Content__system__comments.x", { body: "new" }));

        await CommentService.getInstance().update("Content__system__comments.x", { body: "new", updatedBy: "Content__system__users.7" });

        const merged = buildMock.mock.calls[0][0] as Record<string, unknown>;
        expect(merged.parent).toBe("Content__his__order.1");
        expect(merged.body).toBe("new");
        expect(merged.updatedBy).toBe("Content__system__users.7");
    });

    it("update emits one content:update event with before/after and the editor as actor", async () => {
        const existing = contentMock("Content__system__comments.x", {
            parent: "Content__his__order.1", body: "old", tenant: "Content__system__tenants.T1",
        });
        jest.spyOn(ContentService.getInstance(), "getByNameAndId").mockResolvedValue(existing);
        jest.spyOn(ContentService.getInstance(), "update")
            .mockResolvedValue(contentMock("Content__system__comments.x", { body: "new" }));

        await CommentService.getInstance().update("Content__system__comments.x", { body: "new", updatedBy: "Content__system__users.7" });

        const events = contentEvents();
        expect(events).toHaveLength(1);
        expect(events[0]).toEqual({
            source: ["content", "system", "comments", "Content__system__comments.x"],
            action: "update",
            name: "content:update",
            payload: {
                content: "Content__system__comments.x",
                data: {
                    before: { parent: "Content__his__order.1", body: "old", tenant: "Content__system__tenants.T1" },
                    after: { body: "new" },
                    actor: "Content__system__users.7",
                    tenant: "Content__system__tenants.T1",
                },
            },
        });
        // Timeline refresh still fires alongside the content event.
        expect(emitMock).toHaveBeenCalledWith(expect.objectContaining({ source: ["timeline", "Content__his__order.1"], action: "refresh" }));
    });

    it("remove soft-deletes the comment", async () => {
        const existing = contentMock("Content__system__comments.x", { parent: "Content__his__order.1", body: "old" });
        jest.spyOn(ContentService.getInstance(), "getByNameAndId").mockResolvedValue(existing);
        jest.spyOn(ContentService.getInstance(), "update")
            .mockResolvedValue(contentMock("Content__system__comments.x", { deleted: true }));

        await CommentService.getInstance().remove("Content__system__comments.x", "Content__system__users.7");

        const merged = buildMock.mock.calls[0][0] as Record<string, unknown>;
        expect(merged.deleted).toBe(true);
        expect(merged.updatedBy).toBe("Content__system__users.7");
    });

    it("remove emits one content:delete event with the prior values as before", async () => {
        const existing = contentMock("Content__system__comments.x", { parent: "Content__his__order.1", body: "old" });
        jest.spyOn(ContentService.getInstance(), "getByNameAndId").mockResolvedValue(existing);
        jest.spyOn(ContentService.getInstance(), "update")
            .mockResolvedValue(contentMock("Content__system__comments.x", { body: "old", deleted: true }));

        await CommentService.getInstance().remove("Content__system__comments.x", "Content__system__users.7");

        const events = contentEvents();
        expect(events).toHaveLength(1);
        expect(events[0]).toEqual({
            source: ["content", "system", "comments", "Content__system__comments.x"],
            action: "delete",
            name: "content:delete",
            payload: {
                content: "Content__system__comments.x",
                data: {
                    before: { parent: "Content__his__order.1", body: "old" },
                    after: { body: "old", deleted: true },
                    actor: "Content__system__users.7",
                    tenant: undefined,
                },
            },
        });
    });
});
