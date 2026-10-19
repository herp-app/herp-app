import type { IPairingStatus, IPairingTokenResponse, IPairRequest, IPairResponse } from "herp-types";
import Bcrypt from "bcryptjs";
import * as Configs from "../serverconfig/index.js";
import UserService, { type IAccessTokenClaims, type PairingRefusal, type RequestCredential } from "../system/user/UserService.js";
import User from "../system/user/User.js";
import { bearerFromHeader, isCoreToken } from "../api/rest/plugins/jwt.js";

/**
 * @file Provider of device sessions: pairing a phone, spending refresh tokens (refresh, logout,
 * embedded token) and mirroring an access token into the media cookie. The one place that decides
 * which credential may do what with a session; routes only map its results to status codes.
 */

/** Why minting a pairing token was refused. */
export type PairingTokenRefusal = "credential" | "password";

/** Why mirroring a token into the media cookie was refused. */
export type MediaCookieRefusal = "credential";

/**
 * Device sessions: pairing a phone through a one-time token, and spending refresh tokens
 * (refresh, logout, embedded token) for browsers and phones alike, and the access token behind the
 * media cookie and the embedded token for a page that holds its token in memory (the mobile entry).
 *
 * Registers no permission: minting needs the user's password again, so it grants exactly what a
 * password login grants, and every other action works on the caller's own session only.
 */
class DeviceSessionResolver {
    private static instance: DeviceSessionResolver;

    private constructor() {}

    public static getInstance(): DeviceSessionResolver {
        if (!DeviceSessionResolver.instance) {
            DeviceSessionResolver.instance = new DeviceSessionResolver();
        }
        return DeviceSessionResolver.instance;
    }

    /**
     * Mints a pairing token for the caller, together with the connection settings the browser
     * renders into the QR code.
     *
     * Only an access token of a session that was not itself created by pairing may mint: an api
     * key — whatever header scheme carries it — never, and a phone cannot pair further devices or
     * renew itself. The password is checked against the stored user, reloaded by email so the
     * deleted filter applies.
     */
    public async createPairingToken(args: {
        user: User;
        credential?: RequestCredential;
        tenant?: string;
        password: string;
    }): Promise<IPairingTokenResponse | { reason: PairingTokenRefusal }> {
        const { user, credential, tenant, password } = args;
        if (credential?.kind !== "accessToken" || credential.paired) {
            return { reason: "credential" };
        }

        let stored: User;
        try {
            stored = await UserService.getInstance().getUserByEmail(user.email);
        } catch {
            return { reason: "password" };
        }
        if (
            stored._hid.toString() !== user._hid.toString()
            || stored.values.deleted === true
            || typeof stored.password !== "string"
            || !(await Bcrypt.compare(password, stored.password))
        ) {
            return { reason: "password" };
        }

        const token = UserService.getInstance().createPairingToken(user._hid.toString(), tenant);
        return { ...token, settings: Configs.getMobileConfig() };
    }

    /** The state of the caller's live pairing token, for the browser's poll. */
    public getPairingStatus(user: User): IPairingStatus {
        return UserService.getInstance().getPairingStatus(user._hid.toString());
    }

    /** Drops the caller's live pairing token (the browser closed the QR dialog). */
    public cancelPairingToken(user: User): void {
        UserService.getInstance().cancelPairingToken(user._hid.toString());
    }

    /**
     * Exchanges a pairing token for a device session of the user who minted it. The token is
     * consumed before anything is awaited, so of concurrent pairs with one token exactly one wins.
     * The session lasts `app.mobile.sessionDays` and is listed under Devices as `App: <name>`.
     */
    public async pair(body: IPairRequest): Promise<IPairResponse | { reason: PairingRefusal }> {
        const deviceName = body.deviceName.trim() || "Unknown Device";

        const consumed = UserService.getInstance().consumePairingToken(body.token, deviceName);
        if ("reason" in consumed) {
            return consumed;
        }

        try {
            const user: User | undefined = await UserService.getInstance().getUserById(consumed.userId).catch(() => undefined);
            if (!user || user.values.deleted === true) {
                UserService.getInstance().releasePairingToken(body.token);
                return { reason: "invalid" };
            }

            const tokens = await UserService.getInstance().loginAccessToken({
                user,
                deviceName: `App: ${deviceName}`,
                remember: true,
                source: "pair",
            });

            return {
                token: tokens.accessToken,
                refreshToken: tokens.refreshToken,
                refreshExpiresAt: tokens.refreshExpiresAt.toISOString(),
                ...consumed.tenant ? { tenant: consumed.tenant } : {},
            };
        } catch (error) {
            // No session came of it: the browser must not report the device as connected.
            UserService.getInstance().releasePairingToken(body.token);
            throw error;
        }
    }

    /**
     * A new access token for a refresh token that still holds, or undefined when it does not.
     * Throws when the token could not be checked (database unreachable) — no verdict on it.
     */
    public async refresh(refreshToken: string): Promise<{ token: string } | undefined> {
        const tokens = await UserService.getInstance().refreshAccessToken(refreshToken);
        return tokens ? { token: tokens.accessToken } : undefined;
    }

    /**
     * Ends the device session of a refresh token. Returns whether there was one to end; throws
     * when the token could not be checked (database unreachable).
     */
    public async logout(refreshToken: string): Promise<boolean> {
        return UserService.getInstance().logoutRefreshToken(refreshToken);
    }

    /**
     * The user of a refresh token that still holds — signed, its device whitelisted, the user not
     * deleted — or undefined. For routes that spend the refresh token on something else than an
     * access token (the embedded token of an app).
     */
    public async verifySession(refreshToken: string): Promise<User | undefined> {
        const verified = await UserService.getInstance().verifyRefreshToken(refreshToken);
        return verified?.user;
    }

    /**
     * The access token to mirror into the `x-accessToken` cookie that browser-native media loads
     * (`<img>`, `<video>`, download links) authenticate with — the caller's own bearer token, so
     * nothing is minted. A page that holds its token in memory (the mobile entry, whose token
     * comes from the phone's shell) has no cookie from a login or refresh to show media with.
     *
     * Only a core access token qualifies, paired or not: an api key — whatever header scheme
     * carries it — never, and neither an embedded token, which reaches no core route. The bearer
     * is the token that authenticated the request; it is checked again here, so the cookie never
     * carries something the media routes would refuse.
     */
    public mediaCookieToken(args: {
        credential?: RequestCredential;
        bearer?: string;
    }): { token: string } | { reason: MediaCookieRefusal } {
        const { credential, bearer } = args;
        if (credential?.kind !== "accessToken" || !bearer) {
            return { reason: "credential" };
        }
        try {
            if (!isCoreToken(UserService.getInstance().verifyAccessToken(bearer))) {
                return { reason: "credential" };
            }
        } catch {
            return { reason: "credential" };
        }
        return { token: bearer };
    }

    /**
     * The user an app's embedded token is minted for (see the embedded-token route), or undefined.
     *
     * With an Authorization header the request authenticates by it alone: a core access token —
     * signed, unexpired, not an embedded token (`sid`), its user not deleted — paired or not. Any
     * other header refuses, an api key included; the refresh cookie is not consulted then, so a
     * stale browser cookie never stands in for a refused header. Without the header the refresh
     * cookie must still hold (see verifySession). The route is public, so this is the whole check.
     */
    public async embeddedTokenUser(args: {
        authorization?: string;
        refreshToken?: string;
    }): Promise<User | undefined> {
        const { authorization, refreshToken } = args;
        if (authorization === undefined) {
            return refreshToken ? this.verifySession(refreshToken) : undefined;
        }

        const bearer = bearerFromHeader(authorization);
        if (!bearer) {
            return undefined;
        }
        let claims: IAccessTokenClaims;
        try {
            claims = UserService.getInstance().verifyAccessToken(bearer);
        } catch {
            return undefined;
        }
        if (!isCoreToken(claims)) {
            return undefined;
        }

        const user: User | undefined = await UserService.getInstance().getUserById(claims.id).catch(() => undefined);
        if (!user || user.values.deleted === true) {
            return undefined;
        }
        return user;
    }
}

export default DeviceSessionResolver;
