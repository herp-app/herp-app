import type { IUser } from "herp-types";

/** Values of the user.userType field that count as "human". */
export const HUMAN_USER_TYPES: ReadonlyArray<string> = ["human"];

/** A user is considered human when no userType is set (legacy users) or when
 *  at least one of its userType entries is in the HUMAN_USER_TYPES whitelist. */
export function isHumanUser(user: Pick<IUser, "userType">): boolean {
    const types = user.userType;
    if (!types || types.length === 0) return true;
    return types.some(t => HUMAN_USER_TYPES.includes(t));
}
