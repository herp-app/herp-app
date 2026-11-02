import type HerpConnect from "herp-connect";
import { userTokenOf } from "herp-types/utils";

/**
 * @file A connector acting as the user a request comes from — for app routes (the request's
 * headers, as the core's proxy forwarded them) and nodes (`request.userToken`). Nothing when the
 * request carries no token: the app is not granted actAsUser, or no user was authenticated.
 */

/** Where the delegated user token is read from: a route's request (its headers) or a node's execute request. */
export type UserTokenSource = { headers: Record<string, string | Array<string> | undefined> } | { userToken?: string };

/** `connector` acting as the user the source's token names (see HerpConnect.asUser), or nothing without a token. */
export function userConnectorOf(connector: HerpConnect, source: UserTokenSource): HerpConnect | undefined {
    const token = "headers" in source ? userTokenOf(source.headers) : source.userToken;
    return token ? connector.asUser(token) : undefined;
}
