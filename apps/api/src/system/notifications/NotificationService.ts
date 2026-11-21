import ContentService from "../content/ContentService.js";
import EventLogService from "../eventLogs/EventLogService.js";
import FilterService from "../filters/FilterService.js";
import CronService from "../cron/CronService.js";
import { getAppConfigs } from "../../serverconfig/index.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { IFilter } from "../filters/Filter.js";
import type { INotificationRecord as INotificationRecordBase, INotificationInput, Hid } from "herp-types";
import type { OverrideKeys } from "../utils/TypescriptHelpers.js";

const NOTIFICATION_BUNDLE = "system";
const NOTIFICATION_ENTITY = "notifications";

/** API-side notification shape: references are stored/returned as hids (the
 *  herp-types base uses the populated form). Mirrors the IComment convention. */
export interface INotificationRecord extends OverrideKeys<INotificationRecordBase, {
    recipientRole: Hid;
    mentions?: Hid[];
    createdBy?: Hid;
    updatedBy?: Hid;
}> {}

export type { INotificationInput };

/**
 * Notification module — persistence primitives (permission-less). Permission
 * gating ("recipientRole ∈ my roles") lives in NotificationResolver. A regular
 * content entity, so persistence goes through ContentService.
 *
 * Delivery is **per role**: one record per `recipientRole`, shared by all its
 * users; a dismiss (soft delete) clears it for the whole role.
 */
class NotificationService {
    private static instance: NotificationService;

    public static getInstance(): NotificationService {
        if (!NotificationService.instance) {
            NotificationService.instance = new NotificationService();
        }
        return NotificationService.instance;
    }

    private _schema() {
        return ContentService.getInstance().getContentSchemaByName(NOTIFICATION_BUNDLE, NOTIFICATION_ENTITY);
    }

    /** Signal delivery — the /notifications socket namespace routes this to the
     *  sockets of users holding `recipientRole`. Best-effort. */
    private _emitCreated(recipientRole: string, notificationHid: string) {
        try {
            EventLogService.getInstance().emit({
                source: ["notification", recipientRole],
                action: "create",
                name: "notification:create",
                payload: { content: notificationHid, data: recipientRole },
            });
        } catch {
            /* non-critical */
        }
    }

    /** Create one notification on a role. */
    public async create(input: INotificationInput): Promise<INotificationRecord> {
        const now = new Date();
        const values: IValues = {
            recipientRole: input.recipientRole,
            message: input.message,
            read: false,
            ...(input.type ? { type: input.type } : {}),
            ...(input.title ? { title: input.title } : {}),
            ...(input.severity ? { severity: input.severity } : {}),
            ...(input.icon ? { icon: input.icon } : {}),
            ...(input.removeAfter ? { removeAfter: input.removeAfter } : {}),
            ...(input.source ? { source: input.source } : {}),
            ...(input.mentions ? { mentions: input.mentions } : {}),
            ...(input.author ? { createdBy: input.author, updatedBy: input.author } : {}),
            createdAt: now,
            updatedAt: now,
        };
        const created = await ContentService.getInstance().create(this._schema().build(values));
        this._emitCreated(input.recipientRole, String(created.values._hid ?? ""));
        return created.values as INotificationRecord;
    }

    /**
     * List notifications matching a generic filter (newest first). The caller
     * builds the filter — e.g. `{ recipientRole: { $in: roleHids } }` for the
     * current user's roles.
     */
    public async list(filterFields: IFilter["fields"] = {}): Promise<INotificationRecord[]> {
        const filter = FilterService.getInstance().getFilterSchema(this._schema()).build({ _hid: "", fields: filterFields });
        const result = await ContentService.getInstance().get(NOTIFICATION_BUNDLE, NOTIFICATION_ENTITY, {
            filter,
            sort: { createdAt: -1 },
        });
        return result.data.map((n) => n.cloneValues() as INotificationRecord);
    }

    public async getById(id: string): Promise<INotificationRecord | undefined> {
        const content = await ContentService.getInstance().getByNameAndId({ bundle: NOTIFICATION_BUNDLE, entity: NOTIFICATION_ENTITY, id });
        return content?.cloneValues() as INotificationRecord | undefined;
    }

    /** Mark read (shared across the role's users). */
    public async markRead(id: string, read = true): Promise<INotificationRecord> {
        const existing = await ContentService.getInstance().getByNameAndId({ bundle: NOTIFICATION_BUNDLE, entity: NOTIFICATION_ENTITY, id });
        const merged: IValues = { ...existing.values, read, updatedAt: new Date() };
        const updated = await ContentService.getInstance().update(id, this._schema().build(merged, existing.values));
        return updated.values as INotificationRecord;
    }

    /** Soft-delete (dismiss) — clears for the whole role. */
    public async remove(id: string): Promise<INotificationRecord> {
        const existing = await ContentService.getInstance().getByNameAndId({ bundle: NOTIFICATION_BUNDLE, entity: NOTIFICATION_ENTITY, id });
        const merged: IValues = { ...existing.values, deleted: true, updatedAt: new Date() };
        const removed = await ContentService.getInstance().update(id, this._schema().build(merged, existing.values));
        return removed.values as INotificationRecord;
    }

    /** Register the retention cron job. Called at boot. */
    public init(): void {
        CronService.getInstance().register({
            name: "notifications:retention",
            schedule: "0 3 * * *", // daily at 03:00
            runOnInit: true,
            handler: () => this.purgeExpired(),
        });
    }

    /**
     * Hard-delete soft-deleted (dismissed) notifications older than the
     * configured retention window (`app.notifications.retentionDays`, default
     * 7). Idempotent — safe to run repeatedly / from any instance.
     */
    public async purgeExpired(): Promise<void> {
        const retentionDays = getAppConfigs()?.notifications?.retentionDays ?? 7;
        const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
        const dismissed = await this.list({ deleted: { $eq: true } });
        for (const n of dismissed) {
            if (n.deleted !== true) { continue; }
            const ts = n.updatedAt ? new Date(n.updatedAt).getTime() : 0;
            if (!ts || ts >= cutoff) { continue; }
            try {
                await ContentService.getInstance().deleteByNameAndId(NOTIFICATION_BUNDLE, NOTIFICATION_ENTITY, String(n._hid));
            } catch {
                /* individual failure — keep going */
            }
        }
    }
}

export default NotificationService;
export { NOTIFICATION_BUNDLE, NOTIFICATION_ENTITY };
