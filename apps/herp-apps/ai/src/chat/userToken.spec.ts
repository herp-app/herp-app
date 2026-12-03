import { describe, expect, it } from "@jest/globals";
import { createTokenHolder, tokenExpiry } from "./userToken.js";

/**
 * @file Specs of the token holder of a turn: reading the expiry out of a delegated user token,
 * keeping the token that lives longest, taking a token only from the turn's caller, and giving none
 * once it ran out.
 */

const CALLER = "Content__system__users.aaaaaaaaaaaaaaaaaaaaaaaa";
const OTHER = "Content__system__users.bbbbbbbbbbbbbbbbbbbbbbbb";

/** A token shaped like the core's: three base64url parts, the expiry in seconds in the payload. */
function token(expSeconds: number | undefined, mark = "a"): string {
    const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
    return `${part({ alg: "HS256" })}.${part({ id: CALLER, act: true, mark, ...(expSeconds === undefined ? {} : { exp: expSeconds }) })}.signature`;
}

describe("tokenExpiry", () => {

    it("reads exp as milliseconds", () => {
        expect(tokenExpiry(token(1_000))).toBe(1_000_000);
    });

    it("gives nothing for a token without a readable expiry", () => {
        expect(tokenExpiry(token(undefined))).toBeUndefined();
        expect(tokenExpiry("not-a-token")).toBeUndefined();
        expect(tokenExpiry("a.%%%.c")).toBeUndefined();
        expect(tokenExpiry("")).toBeUndefined();
    });
});

describe("createTokenHolder", () => {

    it("holds the token of the turn's caller", () => {
        const holder = createTokenHolder(CALLER, () => 0);

        expect(holder.offer(CALLER, token(120))).toBe(true);
        expect(holder.newest()).toBe(token(120));
        expect(holder.remainingMs()).toBe(120_000);
    });

    it("takes no token from another caller or from no caller", () => {
        const holder = createTokenHolder(CALLER, () => 0);
        holder.offer(CALLER, token(120));

        expect(holder.offer(OTHER, token(500, "b"))).toBe(false);
        expect(holder.offer(undefined, token(500, "c"))).toBe(false);
        expect(holder.newest()).toBe(token(120));
    });

    it("keeps the token that lives longest", () => {
        const holder = createTokenHolder(CALLER, () => 0);
        holder.offer(CALLER, token(120));

        expect(holder.offer(CALLER, token(140, "b"))).toBe(true);
        expect(holder.offer(CALLER, token(100, "c"))).toBe(false);
        expect(holder.newest()).toBe(token(140, "b"));
    });

    it("takes no token without a readable expiry and none at all", () => {
        const holder = createTokenHolder(CALLER, () => 0);

        expect(holder.offer(CALLER, token(undefined))).toBe(false);
        expect(holder.offer(CALLER, undefined)).toBe(false);
        expect(holder.newest()).toBeUndefined();
        expect(holder.remainingMs()).toBe(0);
    });

    it("gives no token once it ran out", () => {
        let now = 0;
        const holder = createTokenHolder(CALLER, () => now);
        holder.offer(CALLER, token(120));

        now = 119_000;
        expect(holder.remainingMs()).toBe(1_000);
        expect(holder.newest()).toBe(token(120));
        now = 120_000;
        expect(holder.remainingMs()).toBe(0);
        expect(holder.newest()).toBeUndefined();
    });
});
