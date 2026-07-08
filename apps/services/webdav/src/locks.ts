import * as Crypto from "node:crypto";

export interface ILock {
    token: string;
    path: string;
    /** Key id of the principal that took the lock. */
    principal: string;
    owner?: string;
    expiresAt: number;
}

const DEFAULT_TIMEOUT_SECONDS = 600;
const MAX_TIMEOUT_SECONDS = 3600;

/**
 * Pragmatic RFC 4918 class-2 subset: exclusive write locks, depth 0, in
 * memory. This is what Finder and Office require before they agree to
 * save; herp-side conflict handling stays with the Versions system.
 */
export default class LockManager {
    private readonly _locks = new Map<string, ILock>();

    /** Normalized map key of a path. */
    private _key(path: string): string {
        return path.split("/").filter((segment) => segment.length > 0).join("/");
    }

    private _prune(): void {
        const now = Date.now();
        for (const [key, lock] of this._locks) {
            if (lock.expiresAt <= now) this._locks.delete(key);
        }
    }

    public get(path: string): ILock | undefined {
        this._prune();
        return this._locks.get(this._key(path));
    }

    /** Take (or refresh, when `refreshToken` matches) an exclusive lock. */
    public lock(args: {
        path: string;
        principal: string;
        owner?: string;
        timeoutSeconds?: number;
        refreshToken?: string;
    }): { lock: ILock; timeoutSeconds: number } | { conflict: ILock } {
        this._prune();
        const key = this._key(args.path);
        const timeoutSeconds = Math.min(Math.max(args.timeoutSeconds ?? DEFAULT_TIMEOUT_SECONDS, 1), MAX_TIMEOUT_SECONDS);
        const existing = this._locks.get(key);

        if (existing && existing.token !== args.refreshToken && existing.principal !== args.principal) {
            return { conflict: existing };
        }

        const lock: ILock = {
            token: existing && existing.token === args.refreshToken
                ? existing.token
                : `opaquelocktoken:${Crypto.randomUUID()}`,
            path: key,
            principal: args.principal,
            owner: args.owner ?? existing?.owner,
            expiresAt: Date.now() + timeoutSeconds * 1000,
        };
        this._locks.set(key, lock);
        return { lock, timeoutSeconds };
    }

    /** Release by token; true when a lock was removed. */
    public unlock(path: string, token: string): boolean {
        this._prune();
        const key = this._key(path);
        const lock = this._locks.get(key);
        if (!lock || lock.token !== token) return false;
        this._locks.delete(key);
        return true;
    }

    /** Drop any lock on a path (after DELETE/MOVE removed the resource). */
    public release(path: string): void {
        this._locks.delete(this._key(path));
    }

    /**
     * Write barrier: a locked path may only be written when the request's
     * `If` header carries the lock token (or the same principal holds it —
     * several real-world clients re-PUT without repeating the token).
     */
    public mayWrite(path: string, principal: string, ifHeader: string | undefined): boolean {
        this._prune();
        const lock = this._locks.get(this._key(path));
        if (!lock) return true;
        if (lock.principal === principal) return true;
        return ifHeader !== undefined && ifHeader.includes(lock.token);
    }

    /** Parse the Timeout request header ("Second-600", "Infinite, Second-x"). */
    public static parseTimeout(header: string | undefined): number | undefined {
        if (!header) return undefined;
        for (const part of header.split(",")) {
            const match = /Second-(\d+)/i.exec(part.trim());
            if (match) return Number(match[1]);
        }
        return undefined;
    }

    /** Extract the lock token of a Lock-Token header ("<opaquelocktoken:…>"). */
    public static parseLockTokenHeader(header: string | undefined): string | undefined {
        if (!header) return undefined;
        const match = /<([^>]+)>/.exec(header);
        return match ? match[1] : header.trim();
    }
}
