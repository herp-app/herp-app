import { parse } from "herp-expressions";
import type { INotificationSource } from "herp-types";
import type { IValues } from "../fields/BaseCollection.js";
import ContentService from "../content/ContentService.js";
import UserService from "../user/UserService.js";
import NotificationService from "./NotificationService.js";

/**
 * Turns `@`-mentions found in saved content into per-role notifications.
 *
 * Generic: scans every string field for `{{mention(...)}}` pills (so it works
 * for any field that stores mentions, not just comments). Each mentioned user is
 * delivered to via their personal role (the role with `type:"user"`); `@all`
 * fans out to every user's personal role. On update only newly-added mentions
 * fire (diff against the previous value), and the actor is never notified about
 * their own mention.
 */
class MentionNotificationService {
    private static instance: MentionNotificationService;

    public static getInstance(): MentionNotificationService {
        if (!MentionNotificationService.instance) {
            MentionNotificationService.instance = new MentionNotificationService();
        }
        return MentionNotificationService.instance;
    }

    /** Collect mention targets (user hids or "all") from any string field. */
    private _extract(values: IValues | undefined): Set<string> {
        const ids = new Set<string>();
        const walk = (v: unknown) => {
            if (typeof v === "string") {
                for (const e of parse(v)) { if (e.type === "mention" && e.userId) { ids.add(e.userId); } }
            } else if (Array.isArray(v)) {
                v.forEach(walk);
            } else if (v && typeof v === "object") {
                Object.values(v as Record<string, unknown>).forEach(walk);
            }
        };
        walk(values);
        return ids;
    }

    /** The user's personal role hid (role with `type:"user"`; falls back to the
     *  first role). Personal role == single-user delivery point. */
    private async _personalRoleHid(userHid: string): Promise<string | undefined> {
        try {
            const user = await ContentService.getInstance().getByNameAndId({ bundle: "system", entity: "users", id: userHid });
            const roleHids = (user?.values?.roles ?? []) as unknown as string[];
            for (const rh of roleHids) {
                const role = await UserService.getInstance().getRoleById(String(rh));
                if (role?.values?.type === "user") { return String(role.values._hid ?? rh); }
            }
            return roleHids[0] ? String(roleHids[0]) : undefined;
        } catch {
            return undefined;
        }
    }

    private async _allPersonalRoleHids(): Promise<string[]> {
        const res = await ContentService.getInstance().get("system", "users", {});
        const out: string[] = [];
        for (const u of res.data) {
            const r = await this._personalRoleHid(String(u.values._hid));
            if (r) { out.push(r); }
        }
        return out;
    }

    /**
     * Scan `values` for mentions and create notifications for the freshly-added
     * ones. `previousValues` (on update) suppresses re-notifying existing
     * mentions. `source` is the deep-link target the recipient jumps to.
     */
    public async process(args: {
        values: IValues;
        previousValues?: IValues;
        actor?: string;
        source?: INotificationSource;
        tenant?: string;
        message: string;
        title?: string;
    }): Promise<void> {
        const current = this._extract(args.values);
        if (current.size === 0) { return; }
        const prev = this._extract(args.previousValues);
        const fresh = [...current].filter((id) => !prev.has(id));
        if (fresh.length === 0) { return; }

        const actorRole = args.actor ? await this._personalRoleHid(args.actor) : undefined;
        const roleHids = new Set<string>();
        const mentionedUsers: string[] = [];
        for (const id of fresh) {
            if (id === "all") {
                (await this._allPersonalRoleHids()).forEach((r) => roleHids.add(r));
            } else {
                mentionedUsers.push(id);
                const r = await this._personalRoleHid(id);
                if (r) { roleHids.add(r); }
            }
        }
        // Never notify the actor about their own mention.
        if (actorRole) { roleHids.delete(actorRole); }

        for (const roleHid of roleHids) {
            await NotificationService.getInstance().create({
                recipientRole: roleHid,
                type: "mention",
                severity: "info",
                title: args.title,
                message: args.message,
                source: args.source,
                mentions: mentionedUsers,
                author: args.actor,
                tenant: args.tenant,
            });
        }
    }
}

export default MentionNotificationService;
