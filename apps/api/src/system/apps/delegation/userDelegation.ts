import type User from "../../user/User.js";
import type { IUser } from "../../user/User.js";
import type App from "../model/App.js";
import jwt from "jsonwebtoken";
import { APP_USER_TOKEN_HEADER } from "herp-types/utils";
import * as Configs from "../../../serverconfig/index.js";
import AppService from "../AppService.js";
import UserService from "../../user/UserService.js";
import NotFoundError from "../../systemLogMessages/NotFoundError.js";

/**
 * @file Delegated user tokens: an app whose manifest asks for actAsUser, granted by the operator at
 * install or update, acts as the user it works for — minting (app proxy, workflow engine),
 * verifying, and resolving a request signed by the app's key that carries the token to that user,
 * as an acting-app view whose roles never administer (permissions/actingApp). The token is bound to
 * the app record (`sid` = its hid) and to the app's own signature; it is never a credential alone,
 * and a token minted on from a delegated request never outlives the one it came with (`notAfter`).
 * Not bound: the tenant (x-tenant stays the caller's choice — tenants are no security boundary).
 * Known limit: workflows a delegated request starts (manual trigger, content events) run as the
 * full user (Engine._resolveUser), without the acting-app cap, and their app nodes get fresh node
 * tokens (timeout + 60 s, at most an hour); workflows are configured by administrators, not apps —
 * parked in notes/ENHANCEMENT.md.
 */

/** Seconds a token the app proxy forwards with a request lives. */
export const PROXY_USER_TOKEN_TTL_SECONDS = 120;
/** Seconds a node token outlives the node call's timeout. */
export const NODE_USER_TOKEN_GRACE_SECONDS = 60;
/** Seconds a node token lives at most, whatever timeout the app registered. */
export const NODE_USER_TOKEN_MAX_TTL_SECONDS = 3600;

export interface IDelegatedTokenClaims {
    /** The user's hid, `Content__system__users.<hex>`. */
    id: string;
    /** The hid of the app record the token was minted for. */
    sid: string;
    /** Expiry, epoch seconds. */
    exp: number;
}

export type DelegationRefusal = "unsigned" | "invalid" | "not-an-app" | "other-app" | "not-granted" | "user-gone" | "not-a-person";

export type DelegationResult =
    | { user: User; /** signer record hid */ app: string; /** token exp, epoch seconds */ expiresAt: number }
    | { refusal: DelegationRefusal; status: 401 | 403 };

/** The address of an app's service user, as the install creates it (performInstall). */
export function appUserEmail(appName: string): string {
    return `${appName}@herp.app`;
}

/** Whether a user is an app's service user (userType `app`) rather than a person. */
export function isAppServiceUser(user: User): boolean {
    const userType = (user.values as IUser).userType;
    return Array.isArray(userType) && userType.includes("app");
}

/**
 * The installed app whose service user `user` is: exactly one installed record whose service-user
 * address is the user's. None or several (a name two installed records share) → undefined.
 */
export function appOfServiceUser(user: User): App | undefined {
    if (!isAppServiceUser(user)) {
        return undefined;
    }
    const matches = AppService.getInstance().allApps
        .filter((app) => app.values.installed === true && appUserEmail(app.name) === user.email);
    return matches.length === 1 ? matches[0] : undefined;
}

/** Whether an app record may act as the user: installed, and the operator granted its actAsUser. Read live, so an update that drops the grant or an uninstall takes effect at once. */
export function isGranted(app: App): boolean {
    return app.values.installed === true && app.values.actAsUser === true;
}

/** How long a node token lives: the call's timeout plus a grace minute, at most an hour. */
export function nodeUserTokenTtlSeconds(timeoutMs: number): number {
    return Math.min(Math.ceil(timeoutMs / 1000) + NODE_USER_TOKEN_GRACE_SECONDS, NODE_USER_TOKEN_MAX_TTL_SECONDS);
}

/**
 * Signs a delegated user token: HS256 with the core's secret, `act` instead of `access` (so no
 * bearer check takes it), and `iat`/`exp` set by hand, so a token passed on can be capped.
 */
export function signDelegatedToken(claims: { userHid: string; appHid: string; issuedAt: number; expiresAt: number }): string {
    return jwt.sign(
        { id: claims.userHid, sid: claims.appHid, act: true, iat: claims.issuedAt, exp: claims.expiresAt },
        Configs.getServerConfigs().jwtSecret,
    );
}

/**
 * The claims of a delegated user token. Throws when the signature or the expiry fails, or when the
 * token is another kind: an access token or an embedded token (`access`), a refresh token (`jti`),
 * or anything without `act`, a user id, an app hid and an expiry.
 */
export function verifyDelegatedToken(token: string): IDelegatedTokenClaims {
    const claims = jwt.verify(token, Configs.getServerConfigs().jwtSecret, { algorithms: ["HS256"] }) as string
        | { id?: unknown; sid?: unknown; act?: unknown; exp?: unknown; access?: unknown; jti?: unknown };
    if (
        typeof claims === "string"
        || claims.act !== true
        || claims.access !== undefined
        || claims.jti !== undefined
        || typeof claims.id !== "string"
        || typeof claims.sid !== "string"
        || claims.sid === ""
        || typeof claims.exp !== "number"
    ) {
        throw new Error("unauthorized");
    }
    return { id: claims.id, sid: claims.sid, exp: claims.exp };
}

/**
 * A token of `user` for the app record `app` (its hid), living `ttlSeconds` but never past
 * `notAfter` (epoch seconds; the expiry of the delegated token a request came with). Nothing when
 * there is no person to act as (missing, deleted, or an app's service user), when the record is
 * unknown or not granted, or when the cap leaves no time.
 */
export function mintUserToken(args: { user: User | undefined; /** app record hid */ app: string; ttlSeconds: number; notAfter?: number }): string | undefined {
    const { user, app, ttlSeconds, notAfter } = args;
    if (!user || user.values.deleted === true || isAppServiceUser(user)) {
        return undefined;
    }
    const record = AppService.getInstance().allApps.find((candidate) => candidate._hid.toString() === app);
    if (!record || !isGranted(record)) {
        return undefined;
    }
    const now = Math.floor(Date.now() / 1000);
    const expiresAt = Math.min(now + ttlSeconds, notAfter ?? Number.POSITIVE_INFINITY);
    if (expiresAt <= now) {
        return undefined;
    }
    return signDelegatedToken({ userHid: user._hid.toString(), appHid: app, issuedAt: now, expiresAt });
}

/**
 * The user a request signed by `appUser`'s api key acts as, given the token it carries and the
 * header names its signature covered (plugins/delegatedUser). Checked in this order: the signature
 * covered the token (401 unsigned), the token verifies (401 invalid), the signer is the service
 * user of exactly one installed app (403 not-an-app), the token was minted for that record
 * (403 other-app), that record holds the grant (403 not-granted), the token's user exists and is
 * not deleted (401 user-gone) and is a person (403 not-a-person). On success the user is a
 * separate acting-app view (User.withActingApp), never the cached instance.
 */
export async function delegatedUser(args: { appUser: User; token: string; signedHeaders: ReadonlyArray<string> }): Promise<DelegationResult> {
    const { appUser, token, signedHeaders } = args;
    if (!signedHeaders.includes(APP_USER_TOKEN_HEADER)) {
        return { refusal: "unsigned", status: 401 };
    }

    let claims: IDelegatedTokenClaims;
    try {
        claims = verifyDelegatedToken(token);
    } catch {
        return { refusal: "invalid", status: 401 };
    }

    const signer = appOfServiceUser(appUser);
    if (!signer) {
        return { refusal: "not-an-app", status: 403 };
    }
    const signerHid = signer._hid.toString();
    if (claims.sid !== signerHid) {
        return { refusal: "other-app", status: 403 };
    }
    if (signer.values.actAsUser !== true) {
        return { refusal: "not-granted", status: 403 };
    }

    let user: User;
    try {
        user = await UserService.getInstance().getUserById(claims.id);
    } catch (error) {
        // Only a user that is gone refuses the token; anything else (database down) is no verdict
        // on it and propagates — the same rule as UserService.verifyRefreshToken.
        if (error instanceof NotFoundError) {
            return { refusal: "user-gone", status: 401 };
        }
        throw error;
    }
    if (user.values.deleted === true) {
        return { refusal: "user-gone", status: 401 };
    }
    // Minting never names an app's service user; verifying refuses one as well.
    if (isAppServiceUser(user)) {
        return { refusal: "not-a-person", status: 403 };
    }

    return { user: user.withActingApp(signerHid), app: signerHid, expiresAt: claims.exp };
}
