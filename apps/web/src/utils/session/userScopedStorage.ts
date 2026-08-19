/**
 * localStorage that belongs to the signed-in user rather than to the browser:
 * active persona and tenant, open tabs, per-view query/filter state. It must not
 * bleed into the next session — a different user would otherwise start out in
 * their predecessor's workspace.
 */
const USER_SCOPED_STORAGE_KEYS = ["ui", "tabs", "views"];

/** Remembers who the last session belonged to, so a user switch can be detected
 *  even when the previous session ended without an explicit sign-out. */
const LAST_USER_KEY = "lastUser";

export function clearUserScopedStorage(): void {
    for (const key of USER_SCOPED_STORAGE_KEYS) {
        try {
            localStorage.removeItem(key);
        } catch {
            // localStorage unavailable — nothing to clear
        }
    }
}

export function getLastUserHid(): string | undefined {
    try {
        return localStorage.getItem(LAST_USER_KEY) ?? undefined;
    } catch {
        return undefined;
    }
}

export function setLastUserHid(hid: string): void {
    try {
        localStorage.setItem(LAST_USER_KEY, hid);
    } catch {
        // localStorage unavailable — user-switch detection degrades to "always clear"
    }
}
