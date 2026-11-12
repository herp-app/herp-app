import { describe, expect, it } from "vitest";
import type { IUser } from "herp-types";
import { isHumanUser, isUserOfTypes } from "./userTypes";

/**
 * @file Which users count as human, and which match a list of user types: a user without a type
 * predates the field and counts as human.
 */
const user = (userType?: string[]) => ({ userType }) as Pick<IUser, "userType">;

describe("isHumanUser", () => {
    it("counts humans and users without a type", () => {
        expect(isHumanUser(user(["human"]))).toBe(true);
        expect(isHumanUser(user())).toBe(true);
        expect(isHumanUser(user(["technical"]))).toBe(false);
        expect(isHumanUser(user(["app"]))).toBe(false);
    });
});

describe("isUserOfTypes", () => {
    it("matches a user with one of the types, a user without a type as human", () => {
        const types = ["human", "technical"];
        expect(isUserOfTypes(user(["technical"]), types)).toBe(true);
        expect(isUserOfTypes(user(["human"]), types)).toBe(true);
        expect(isUserOfTypes(user(), types)).toBe(true);
        expect(isUserOfTypes(user(["app"]), types)).toBe(false);
        expect(isUserOfTypes(user(), ["technical"])).toBe(false);
    });
});
