import { describe, expect, it } from "@jest/globals";
import { mayCall, readCaller } from "./access.js";
import type { ICallerSource } from "./access.js";
import type { IEndpoint } from "./endpointRegistry.js";

/**
 * @file Who calls and whether they may: the caller is the user the core forwarded, with the roles
 * the core reports for that user's token; an endpoint opens to its allowed users and to users with
 * one of its allowed roles, and to nobody when it names neither.
 */

const PAULA = "Content__system__users.6af3210e12a5b8a0c3e1f020";
const SHOP = "Content__system__roles.6af3210e12a5b8a0c3e1f021";
const STAFF = "Content__system__roles.6af3210e12a5b8a0c3e1f022";

function endpoint(allowedUsers: string[], allowedRoles: string[]): IEndpoint {
    return { _hid: "Content__gateway__endpoint.6af3210e12a5b8a0c3e1f023", path: "orders", label: "Orders", allowedUsers, allowedRoles, mode: { kind: "action", workflow: "Workflow.6af3210e12a5b8a0c3e1f024", inputFields: [] } };
}

describe("mayCall", () => {
    it("opens to an allowed user and to a user with an allowed role", () => {
        expect(mayCall(endpoint([PAULA], []), { userHid: PAULA, roles: [] })).toBe(true);
        expect(mayCall(endpoint([], [SHOP]), { userHid: PAULA, roles: [STAFF, SHOP] })).toBe(true);
    });

    it("stays closed to everybody else, and to everybody when it names nobody", () => {
        expect(mayCall(endpoint([], [SHOP]), { userHid: PAULA, roles: [STAFF] })).toBe(false);
        expect(mayCall(endpoint([], []), { userHid: PAULA, roles: [SHOP] })).toBe(false);
    });
});

describe("readCaller", () => {
    function connectorAnswering(user: unknown) {
        const paths: string[] = [];
        const connector: ICallerSource = {
            rest: {
                get: async <T>(path: string): Promise<{ data: T }> => {
                    paths.push(path);
                    return { data: { user } as T };
                },
            },
        };
        return { connector, paths };
    }

    it("is the forwarded user with the roles the core reports for the token", async () => {
        const { connector, paths } = connectorAnswering({ _hid: PAULA, roles: [SHOP, 7] });
        await expect(readCaller({ "x-herp-caller": PAULA }, connector)).resolves.toEqual({ userHid: PAULA, roles: [SHOP] });
        expect(paths).toEqual(["/users/info"]);
    });

    it("is nobody without a forwarded user, or when the token belongs to someone else", async () => {
        await expect(readCaller({}, connectorAnswering({ _hid: PAULA }).connector)).resolves.toBeUndefined();
        await expect(readCaller({ "x-herp-caller": PAULA }, connectorAnswering({ _hid: "Content__system__users.6af3210e12a5b8a0c3e1f025" }).connector)).resolves.toBeUndefined();
    });
});
