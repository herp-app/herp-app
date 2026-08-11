import LockManager from "./locks.js";

describe("LockManager", () => {
    it("grants and finds an exclusive lock", () => {
        const locks = new LockManager();
        const result = locks.lock({ path: "a/b.pdf", principal: "key1" });
        expect("lock" in result && result.lock.token.startsWith("opaquelocktoken:")).toBe(true);
        expect(locks.get("a/b.pdf")?.principal).toBe("key1");
    });

    it("rejects a second principal while locked", () => {
        const locks = new LockManager();
        locks.lock({ path: "a/b.pdf", principal: "key1" });
        const second = locks.lock({ path: "a/b.pdf", principal: "key2" });
        expect("conflict" in second).toBe(true);
    });

    it("refreshes with the existing token", () => {
        const locks = new LockManager();
        const first = locks.lock({ path: "a/b.pdf", principal: "key1" });
        if (!("lock" in first)) throw new Error("expected lock");
        const refreshed = locks.lock({ path: "a/b.pdf", principal: "key1", refreshToken: first.lock.token });
        expect("lock" in refreshed && refreshed.lock.token).toBe(first.lock.token);
    });

    it("unlocks only with the matching token", () => {
        const locks = new LockManager();
        const result = locks.lock({ path: "a/b.pdf", principal: "key1" });
        if (!("lock" in result)) throw new Error("expected lock");
        expect(locks.unlock("a/b.pdf", "opaquelocktoken:wrong")).toBe(false);
        expect(locks.unlock("a/b.pdf", result.lock.token)).toBe(true);
        expect(locks.get("a/b.pdf")).toBeUndefined();
    });

    it("gates writes on foreign locks via the If header", () => {
        const locks = new LockManager();
        const result = locks.lock({ path: "a/b.pdf", principal: "key1" });
        if (!("lock" in result)) throw new Error("expected lock");

        expect(locks.mayWrite("a/b.pdf", "key2", undefined)).toBe(false);
        expect(locks.mayWrite("a/b.pdf", "key2", `(<${result.lock.token}>)`)).toBe(true);
        // The owner may keep writing without repeating the token.
        expect(locks.mayWrite("a/b.pdf", "key1", undefined)).toBe(true);
        expect(locks.mayWrite("other.pdf", "key2", undefined)).toBe(true);
    });

    it("expires locks after their timeout", () => {
        const locks = new LockManager();
        const result = locks.lock({ path: "a/b.pdf", principal: "key1", timeoutSeconds: 1 });
        if (!("lock" in result)) throw new Error("expected lock");
        // Force expiry instead of sleeping.
        result.lock.expiresAt = Date.now() - 1;
        expect(locks.get("a/b.pdf")).toBeUndefined();
    });

    it("normalizes paths to one lock key", () => {
        const locks = new LockManager();
        locks.lock({ path: "/a/b.pdf", principal: "key1" });
        expect(locks.get("a/b.pdf")).toBeDefined();
    });

    it("parses timeout and lock-token headers", () => {
        expect(LockManager.parseTimeout("Second-600")).toBe(600);
        expect(LockManager.parseTimeout("Infinite, Second-4100000000")).toBe(4100000000);
        expect(LockManager.parseTimeout(undefined)).toBeUndefined();
        expect(LockManager.parseLockTokenHeader("<opaquelocktoken:abc>")).toBe("opaquelocktoken:abc");
        expect(LockManager.parseLockTokenHeader("opaquelocktoken:abc")).toBe("opaquelocktoken:abc");
    });
});
