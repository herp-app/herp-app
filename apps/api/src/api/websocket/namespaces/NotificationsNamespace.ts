import type { EventListenerMap, ISocketEventsClient, ISocketEventsServer } from "herp-types";
import type { Socket, DefaultEventsMap } from "socket.io";
import NamespaceSocket from "../NamespaceSocket.js";
import NotificationResolver from "../../../resolvers/NotificationResolver.js";
import type { INotificationRecord } from "../../../system/notifications/NotificationService.js";
import EventLogService from "../../../system/eventLogs/EventLogService.js";
import type EventLog from "../../../system/eventLogs/EventLog.js";
import type User from "../../../system/user/User.js";

type NotificationEventsServer = {
    /** The connecting user's open notifications (also re-sent on any change). */
    init: INotificationRecord[];
};

/**
 * `/notifications` namespace — user-scoped delivery. On connect (and whenever a
 * notification for one of the user's roles is created) it sends the user's open
 * notifications. Goes through NotificationResolver only (permission + role
 * scoping live there); EventLogService is just the event bus that signals when
 * to re-fetch.
 */
export default class NotificationsNamespace extends NamespaceSocket<{}, NotificationEventsServer> {

    constructor(ws) {
        super(ws, "/notifications");
    }

    protected _socket(socket: Socket<EventListenerMap<{} & ISocketEventsClient>, EventListenerMap<NotificationEventsServer & ISocketEventsServer>, DefaultEventsMap, any>): void {
        const user = (socket as unknown as { User?: User }).User;
        if (!user) { return; }
        const roleHids = (user.roles ?? []).map((r) => String(r));

        const refresh = async () => {
            try {
                const result = await NotificationResolver.getInstance().list({ user }) as { data: INotificationRecord[] };
                this.emit("init", result.data, socket);
            } catch {
                /* no permission / transient — non-critical */
            }
        };

        // Initial push.
        refresh();

        // Re-push when a notification for one of this user's roles is created.
        const callback = (event: EventLog) => {
            const recipientRole = String(event.cloneValues().payload?.data ?? "");
            if (roleHids.includes(recipientRole)) { refresh(); }
        };
        EventLogService.getInstance().on(["notification"], callback);

        socket.on("disconnect", () => {
            EventLogService.getInstance().off(callback);
        });
    }
}
