/**
 * Maps a WebDAV failure (the upstream herp status + reason + path) onto a
 * stable `causeCode` plus the two message channels: a plain **user** text
 * for the herp bell and a **log** line (technical detail) for the admin log.
 *
 * Pure and side-effect-free — the {@link Notifier} decides whether to fire,
 * throttles, and delivers. Returning `undefined` means "don't notify" (noise
 * or nothing actionable). See NOTIFICATIONS.md for the full catalogue.
 */

export type Severity = "error" | "warning" | "info";

export interface NotifyEvent {
    code: string;
    severity: Severity;
    /** herp bell message; omit ⇒ log-only (technical, no useful user text). */
    userMessage?: string;
    /** herp system-log line (admin). Always present. */
    logMessage: string;
}

/** `leaf` = last path segment (the file on a PUT/DELETE, or the folder on a
 *  folder-open), `parent` = the segment above it. Matchers pick whichever is
 *  semantically the "folder" for their case. */
function names(path: string): { leaf: string; parent: string } {
    const segments = path.split("/").filter((segment) => segment.length > 0);
    return {
        leaf: segments[segments.length - 1] ?? "",
        parent: segments[segments.length - 2] ?? "",
    };
}

interface INotifyCtx {
    leaf: string;
    parent: string;
    reason: string;
}

interface IMatcher {
    when: (reason: string, status: number) => boolean;
    code: string;
    severity: Severity;
    /** ctx-aware texts; `user` may return undefined for log-only cases. */
    user?: (ctx: INotifyCtx) => string | undefined;
    log: (ctx: INotifyCtx) => string;
}

const has = (needle: string) => (reason: string): boolean => reason.toLowerCase().includes(needle.toLowerCase());

/** Order matters — first match wins. */
const MATCHERS: Array<IMatcher> = [
    // ── B — misconfiguration ─────────────────────────────────────────────
    {
        when: has("must be an array"),
        code: "cfg.fieldNotArray",
        severity: "error",
        user: ({ leaf, parent }) => `Couldn't save “${leaf}” to “${parent}” — this folder is set up incorrectly. An admin has been notified.`,
        log: ({ parent, reason }) => `Misconfigured asset folder “${parent}”: ${reason}. The field is a FieldMultiple (array) but the mount declares multiple:false — set multiple:true.`,
    },
    {
        when: has("must contain at least"),
        code: "cfg.minItems",
        severity: "warning",
        user: ({ parent }) => `“${parent}” must keep at least one file. You can replace a file (drop one with the same name), but you can't remove the last one here.`,
        log: ({ parent, reason }) => `Delete/empty rejected in “${parent}”: ${reason}. The field requires ≥1 item (optional:false) — make it optional to allow emptying (Finder's copy-replace deletes first).`,
    },
    {
        when: has("is not an asset id"),
        code: "cfg.fieldRequiredEmpty",
        severity: "error",
        user: () => `Couldn't save this — a required field on the record is empty and the setup needs an admin fix. An admin has been notified.`,
        log: ({ reason }) => `Update rejected by strict validation: ${reason}. A required single-asset field is empty — make it optional or fill it (cf. the previewImage migration).`,
    },
    {
        when: has("does not exist"),
        code: "cfg.entityMissing",
        severity: "error",
        // Folder-open failure ⇒ the failing folder is the LAST segment.
        user: ({ leaf }) => `“${leaf}” can't be opened right now — it's misconfigured. An admin has been notified.`,
        log: ({ leaf, reason }) => `Mount folder “${leaf}” query failed: ${reason}. Check the mount's entity/bundle name (e.g. sales__order → ordermanagement__order).`,
    },
    {
        when: has("missing assetType"),
        code: "cfg.assetTypeMissing",
        severity: "error",
        user: ({ parent }) => `Uploads to “${parent}” are disabled — it's misconfigured. An admin has been notified.`,
        log: ({ parent, reason }) => `Upload folder “${parent}” has no assetType in the mount config: ${reason}.`,
    },

    // ── D — single/multiple semantics (reason is already user-friendly) ──
    {
        when: has("holds a single file"),
        code: "slot.occupied",
        severity: "info",
        user: ({ reason }) => reason,
        log: ({ reason }) => reason,
    },
    {
        when: has("currently not readable"),
        code: "slot.hiddenOccupied",
        severity: "warning",
        user: ({ reason }) => reason,
        log: ({ reason }) => reason,
    },
    {
        when: has("id is not readable"),
        code: "slot.createUnreadable",
        severity: "error",
        user: ({ leaf }) => `Couldn't attach “${leaf}” — your account is missing a permission. An admin has been notified.`,
        log: ({ reason }) => `${reason} — grant the user Asset:read / content read on system__assets.`,
    },

    // ── C — extension gate (reason lists the allowed types) ──────────────
    {
        when: (reason) => has("not allowed")(reason) || has("no extension")(reason),
        code: "gate.extension",
        severity: "warning",
        user: ({ reason }) => reason,
        log: ({ reason }) => reason,
    },

    // ── A — permissions ──────────────────────────────────────────────────
    {
        when: (reason, status) => status === 403 && has("permission")(reason),
        code: "perm.denied",
        severity: "error",
        user: ({ parent }) => `You don't have permission to change files in “${parent}”. Ask an admin to grant access.`,
        log: ({ reason }) => `Permission denied: ${reason}.`,
    },
];

export function classifyFailure(status: number, reason: string, path: string): NotifyEvent | undefined {
    // Not-found is a normal client condition (stale paths, package probes).
    if (status === 404) return undefined;

    const ctx: INotifyCtx = { ...names(path), reason };
    for (const matcher of MATCHERS) {
        if (matcher.when(reason, status)) {
            return {
                code: matcher.code,
                severity: matcher.severity,
                userMessage: matcher.user?.(ctx),
                logMessage: matcher.log(ctx),
            };
        }
    }

    // Unmatched server-side failure → the backend is unhappy; tell the user
    // something soft and log the detail. Unmatched 4xx stays silent (noise).
    if (status >= 500) {
        return {
            code: "sys.unavailable",
            severity: "error",
            userMessage: "herp is briefly unavailable — your change wasn't saved. Try again in a moment.",
            logMessage: `Upstream ${status}: ${reason}`,
        };
    }
    return undefined;
}
