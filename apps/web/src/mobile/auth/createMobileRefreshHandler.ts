import Axios from "axios";
import Config from "../../Config";
import type { RefreshHandler } from "../../utils/tokenManager";
import type { PageBridge } from "../bridge/pageBridge";

/**
 * @file Refresh handler of the mobile entry: asks the shell for a fresh token over the bridge and
 * mirrors it into the media cookie (`POST /api/users/media-cookie`) before it resolves, so images
 * loaded right after a refresh already carry the new token.
 */

/**
 * Its own axios instance, without the app's interceptors: the global request interceptor would
 * replace the Bearer with the old in-memory token, and a 401 here must not start a token refresh
 * (that refresh is what is waiting for this request — it would wait for itself).
 */
const mediaCookieClient = Axios.create({ withCredentials: true });

/**
 * Mirrors `token` into the `x-accessToken` cookie that browser-native media loads (`<img>`,
 * the asset viewer) authenticate with. Mints nothing; rejects when the server refuses.
 */
export async function postMediaCookie(token: string): Promise<void> {
    await mediaCookieClient.post(`${Config.backend_uri}/users/media-cookie`, undefined, {
        headers: { Authorization: `Bearer ${token}` },
    });
}

/**
 * The mobile entry's token refresh: a token from the shell, then the media cookie renewed with it.
 * Resolves only after the cookie request has finished, so whoever awaits a refresh (the asset
 * viewer before it opens, a retried request) finds cookie and token matching. A failed cookie
 * request is not fatal — the token is still good for every API call.
 */
export function createMobileRefreshHandler(
    bridge: Pick<PageBridge, "requestToken">,
    mirrorCookie: (token: string) => Promise<void> = postMediaCookie,
): RefreshHandler {
    return async () => {
        const grant = await bridge.requestToken();
        if (!grant) return undefined;
        try {
            await mirrorCookie(grant.token);
        } catch {
            // Media may fail to load until the next refresh; API calls are unaffected.
        }
        return grant;
    };
}
