import { eventToContentChange } from "./eventToContentChange.js";

describe("eventToContentChange", () => {

    it("maps a content:update event with before/after/actor", () => {
        const input = eventToContentChange({
            action: "update",
            source: ["content", "his", "order", "Content__his__order.1"],
            payload: {
                content: "Content__his__order.1",
                data: {
                    before: { name: "old" },
                    after: { name: "new" },
                    actor: "User.7",
                    tenant: "Tenant.T1",
                },
            },
        });
        expect(input).toEqual({
            action: "update",
            parentHid: "Content__his__order.1",
            before: { name: "old" },
            after: { name: "new" },
            actor: "User.7",
            tenant: "Tenant.T1",
        });
    });

    it("yields no version for a write that asked for none", () => {
        const input = eventToContentChange({
            action: "update",
            source: ["content", "om", "inquiry", "Content__om__inquiry.1"],
            payload: {
                content: "Content__om__inquiry.1",
                data: { before: { offerTexts: null }, after: { offerTexts: "{}" }, actor: "User.7", skipVersion: true },
            },
        });
        expect(input).toBeNull();
    });

    it("maps a create event (no before)", () => {
        const input = eventToContentChange({
            action: "create",
            source: ["content", "his", "order", "Content__his__order.2"],
            payload: { content: "Content__his__order.2", data: { after: { name: "x" }, actor: "User.7" } },
        });
        expect(input?.action).toBe("create");
        expect(input?.before).toBeUndefined();
        expect(input?.after).toEqual({ name: "x" });
    });

    it("falls back to source[3] when payload.content is missing", () => {
        const input = eventToContentChange({
            action: "delete",
            source: ["content", "his", "order", "Content__his__order.3"],
            payload: { data: {} },
        });
        expect(input?.parentHid).toBe("Content__his__order.3");
    });

    it("returns null for a non-versioned action", () => {
        expect(eventToContentChange({
            action: "read",
            source: ["content", "his", "order", "Content__his__order.4"],
        })).toBeNull();
    });

    it("returns null when no parent hid can be resolved", () => {
        expect(eventToContentChange({ action: "update", source: ["content"], payload: {} })).toBeNull();
        expect(eventToContentChange({ action: "update" })).toBeNull();
    });

    it("tolerates a missing payload.data", () => {
        const input = eventToContentChange({
            action: "update",
            source: ["content", "his", "order", "Content__his__order.5"],
            payload: { content: "Content__his__order.5" },
        });
        expect(input).toEqual({
            action: "update",
            parentHid: "Content__his__order.5",
            before: undefined,
            after: undefined,
            actor: undefined,
            tenant: undefined,
        });
    });
});
