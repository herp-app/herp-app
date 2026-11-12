import { callerOf } from "herp-types/utils";
import type { IEndpoint } from "./endpointRegistry.js";

/**
 * @file Who calls the gateway and whether they may call an endpoint. The caller is the user the
 * core authenticated and forwarded (`x-herp-caller`); their roles come from the core itself, read
 * with the user token of the request, so a client can claim neither. An endpoint opens to the users
 * it allows and to users with one of the roles it allows, and to nobody when it names neither. What
 * the caller may then do with the data is still the instance's decision.
 */

export interface ICaller {
    userHid: string;
    roles: string[];
}

/** The slice of a user connector the caller read needs (mockable in specs). */
export interface ICallerSource {
    rest: { get<T>(path: string): Promise<{ data: T }> };
}

interface IUserInfo {
    user?: { _hid?: unknown; roles?: unknown };
}

/**
 * The calling user with their roles, or undefined without a forwarded user or when the token the
 * connector carries belongs to someone else.
 */
export async function readCaller(headers: Record<string, string | Array<string> | undefined>, connector: ICallerSource): Promise<ICaller | undefined> {
    const userHid = callerOf(headers);
    if (userHid === undefined) return undefined;
    const info = (await connector.rest.get<IUserInfo>("/users/info")).data;
    if (info.user?._hid !== userHid) return undefined;
    const roles = Array.isArray(info.user.roles) ? info.user.roles.filter((role): role is string => typeof role === "string") : [];
    return { userHid, roles };
}

/** Whether `caller` may call `endpoint`: named as a user, or holding one of its roles. */
export function mayCall(endpoint: IEndpoint, caller: ICaller): boolean {
    return endpoint.allowedUsers.includes(caller.userHid) || caller.roles.some((role) => endpoint.allowedRoles.includes(role));
}
