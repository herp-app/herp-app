/**
 * @file localStorage (and per-tab sessionStorage) that belongs to the signed-in user rather than
 * to the browser: active persona and tenant, open tabs, per-view query/filter state, the window
 * start and collapsed groups of a planner view, the mode and day of a calendar view, the workflow
 * jobs a tab fired. It must not bleed into the next session — a different user would otherwise
 * start out in their predecessor's workspace.
 */
const USER_SCOPED_STORAGE_KEYS = ["ui", "tabs", "views", "planner", "calendar"];

/** sessionStorage key of the jobs this tab fired (workflow tasks of those jobs open here). */
export const FIRED_WORKFLOW_JOBS_SESSION_KEY = "workflowTasks:firedJobs";

/** sessionStorage keys that belong to the signed-in user (per tab). */
const USER_SCOPED_SESSION_STORAGE_KEYS = [FIRED_WORKFLOW_JOBS_SESSION_KEY];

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
    for (const key of USER_SCOPED_SESSION_STORAGE_KEYS) {
        try {
            sessionStorage.removeItem(key);
        } catch {
            // sessionStorage unavailable — nothing to clear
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
