import { describe, it, expect, vi } from "vitest";
import type { AccessTokenGrant } from "../../utils/tokenManager";
import { createMobileRefreshHandler } from "./createMobileRefreshHandler";

/**
 * @file Unit tests of the mobile refresh handler: resolves only after the media-cookie POST, a
 * failed media cookie is not fatal, and no token from the shell means no token.
 */

function deferred<T>() {
    let resolve: (value: T) => void = () => undefined;
    let reject: (reason: unknown) => void = () => undefined;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

async function flush(): Promise<void> {
    for (let i = 0; i < 5; i++) await Promise.resolve();
}

describe("createMobileRefreshHandler", () => {
    it("resolves with the shell's grant only after the media-cookie request has finished", async () => {
        const grant: AccessTokenGrant = { token: "token-2", expiresIn: 170 };
        const cookie = deferred<void>();
        const mirrorCookie = vi.fn(() => cookie.promise);
        const handler = createMobileRefreshHandler({ requestToken: () => Promise.resolve(grant) }, mirrorCookie);

        let result: AccessTokenGrant | undefined | "pending" = "pending";
        void handler().then((value) => { result = value; });
        await flush();

        expect(mirrorCookie).toHaveBeenCalledWith("token-2");
        expect(result).toBe("pending");

        cookie.resolve();
        await flush();
        expect(result).toEqual(grant);
    });

    it("still hands out the token when the media-cookie request fails", async () => {
        const grant: AccessTokenGrant = { token: "token-3", expiresIn: 90 };
        const mirrorCookie = vi.fn(() => Promise.reject(new Error("403")));
        const handler = createMobileRefreshHandler({ requestToken: () => Promise.resolve(grant) }, mirrorCookie);

        await expect(handler()).resolves.toEqual(grant);
        expect(mirrorCookie).toHaveBeenCalledTimes(1);
    });

    it("resolves undefined without a cookie request when the shell has no token", async () => {
        const mirrorCookie = vi.fn(() => Promise.resolve());
        const handler = createMobileRefreshHandler({ requestToken: () => Promise.resolve(undefined) }, mirrorCookie);

        await expect(handler()).resolves.toBeUndefined();
        expect(mirrorCookie).not.toHaveBeenCalled();
    });
});
