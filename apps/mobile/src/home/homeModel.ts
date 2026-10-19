import type { IMobileTrigger } from "herp-types";
import { assetHidOf } from "../media/assetImage";
import type { IMobileUserInfo } from "../session/sessionClient";

/**
 * @file Pure helpers of the home screen (plan §4): card grouping, user and tenant labels.
 */

export interface ITriggerGroup {
    /** Undefined for the ungrouped cards, which come first and have no header. */
    group: string | undefined;
    triggers: IMobileTrigger[];
}

/** Stable identity of a card: workflow plus trigger key. */
export function triggerKey(trigger: Pick<IMobileTrigger, "workflow" | "trigger">): string {
    return `${trigger.workflow}#${trigger.trigger ?? ""}`;
}

/** Ungrouped cards first (no header), then the groups in the order the server lists them. */
export function groupTriggers(triggers: readonly IMobileTrigger[]): ITriggerGroup[] {
    const ungrouped: IMobileTrigger[] = [];
    const groups = new Map<string, IMobileTrigger[]>();
    for (const trigger of triggers) {
        const group = typeof trigger.group === "string" ? trigger.group.trim() : "";
        if (group.length === 0) {
            ungrouped.push(trigger);
            continue;
        }
        const list = groups.get(group);
        if (list) list.push(trigger);
        else groups.set(group, [trigger]);
    }
    const result: ITriggerGroup[] = [];
    if (ungrouped.length > 0) result.push({ group: undefined, triggers: ungrouped });
    for (const [group, list] of groups) result.push({ group, triggers: list });
    return result;
}

/** "Real Name", else the username, else a neutral word. */
export function displayName(user: IMobileUserInfo | undefined): string {
    return user?.realName ?? user?.username ?? "Account";
}

/** Up to two initials of the real name (or the username). */
export function initials(user: IMobileUserInfo | undefined): string {
    const source = (user?.realName ?? user?.username ?? "").trim();
    if (source.length === 0) return "?";
    const words = source.split(/[\s._-]+/).filter((word) => word.length > 0);
    const letters = words.length >= 2
        ? [Array.from(words[0]!)[0], Array.from(words[words.length - 1]!)[0]]
        : Array.from(words[0] ?? source).slice(0, 2);
    return letters.join("").toUpperCase();
}

/** Host (with port) of an origin, for "Connected to …" lines. */
export function hostOf(origin: string): string {
    try {
        return new URL(origin).host;
    } catch {
        return origin;
    }
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "15 Jan 2027" for an ISO date, or the input when it does not parse. */
export function formatDay(iso: string): string {
    const time = Date.parse(iso);
    if (Number.isNaN(time)) return iso;
    const date = new Date(time);
    return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

/** Label of the active tenant when the session has none: the server then uses its default. */
export const DEFAULT_TENANT_LABEL = "Default tenant";
/** Label of a record whose `_label` is missing. A hid is never shown. */
export const UNNAMED_LABEL = "Unnamed";
/** Label of the active tenant while the tenant list is still loading. */
export const PENDING_TENANT_LABEL = "Tenant";

/**
 * The record's label as the core sends it (`_label`, attached by the api's LabelService from the
 * entity's reference label template), else "Unnamed". The shell never picks fields itself.
 */
export function recordLabel(record: unknown): string {
    if (typeof record !== "object" || record === null) return UNNAMED_LABEL;
    const label = (record as { _label?: unknown })._label;
    return typeof label === "string" && label.trim().length > 0 ? label.trim() : UNNAMED_LABEL;
}

/** One entry of `GET /content/system/tenants`, reduced to what the shell shows. */
export interface ITenantOption {
    hid: string;
    label: string;
    /** Asset hid of the logo. */
    logo: string | undefined;
}

/** The tenant list answer → options; rows without a string `_hid` are left out, duplicates too. */
export function parseTenantList(value: unknown): ITenantOption[] {
    const data = typeof value === "object" && value !== null ? (value as { data?: unknown }).data : undefined;
    if (!Array.isArray(data)) return [];
    const options: ITenantOption[] = [];
    const seen = new Set<string>();
    for (const row of data) {
        if (typeof row !== "object" || row === null) continue;
        const hid = (row as { _hid?: unknown })._hid;
        if (typeof hid !== "string" || hid.length === 0 || seen.has(hid)) continue;
        seen.add(hid);
        options.push({ hid, label: recordLabel(row), logo: assetHidOf((row as { logo?: unknown }).logo) });
    }
    return options;
}

export type TenantLookup =
    | { kind: "loaded"; tenants: readonly ITenantOption[] }
    /** 403: the user may not list tenants. */
    | { kind: "forbidden" }
    /** The list could not be loaded (offline, another error); a retry may still get it. */
    | { kind: "failed" }
    /** Still loading. */
    | { kind: "unknown" };

/**
 * The lookup after a failed load: a list already shown stays (the tenants rarely change), a 403
 * says the user may not list them, anything else is `failed` instead of "still loading".
 */
export function tenantLookupAfterFailure(previous: TenantLookup, forbidden: boolean): TenantLookup {
    if (forbidden) return { kind: "forbidden" };
    return previous.kind === "loaded" ? previous : { kind: "failed" };
}

/** The listed tenants other than `tenant` (hids), e.g. further scopes for an avatar. */
export function otherTenantHids(tenant: string | undefined, lookup: TenantLookup): string[] {
    return lookup.kind === "loaded" ? lookup.tenants.map((option) => option.hid).filter((hid) => hid !== tenant) : [];
}

export interface IActiveTenant {
    /** What the bottom bar shows. Never a hid. */
    label: string;
    /** Asset hid of the logo, when the list names one. */
    logo: string | undefined;
}

/** The session's tenant as the bottom bar and the sheet show it. */
export function activeTenant(tenant: string | undefined, lookup: TenantLookup): IActiveTenant {
    if (!tenant) return { label: DEFAULT_TENANT_LABEL, logo: undefined };
    if (lookup.kind === "unknown") return { label: PENDING_TENANT_LABEL, logo: undefined };
    if (lookup.kind === "loaded") {
        const match = lookup.tenants.find((candidate) => candidate.hid === tenant);
        if (match) return { label: match.label, logo: match.logo };
    }
    return { label: UNNAMED_LABEL, logo: undefined };
}
