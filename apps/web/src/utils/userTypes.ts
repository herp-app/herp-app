import type { IUser } from "herp-types";

/**
 * @file The user types the web tells apart: who counts as human (presence, mentions, the user
 * picker) and who matches a given list of types (the user picker of the api key form).
 */

/** Values of the user.userType field that count as "human". */
export const HUMAN_USER_TYPES: ReadonlyArray<string> = ["human"];

/** A user is considered human when no userType is set (legacy users) or when
 *  at least one of its userType entries is in the HUMAN_USER_TYPES whitelist. */
export function isHumanUser(user: Pick<IUser, "userType">): boolean {
    const types = user.userType;
    if (!types || types.length === 0) return true;
    return types.some(t => HUMAN_USER_TYPES.includes(t));
}

/** Whether a user has one of `userTypes`; a user without a type predates the field and counts as human. */
export function isUserOfTypes(user: Pick<IUser, "userType">, userTypes: ReadonlyArray<string>): boolean {
    const types = user.userType;
    if (!types || types.length === 0) return userTypes.includes("human");
    return types.some((type) => userTypes.includes(type));
}
