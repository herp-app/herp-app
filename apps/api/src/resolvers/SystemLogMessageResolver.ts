import PermissionService from "../system/permissions/PermissionService.js";
import PermissionError from "../system/permissions/PermissionError.js";
import SystemLogMessageService from "../system/systemLogMessages/SystemLogMessageService.js";
import type { ISystemLogMessage, SystemLogSource } from "../system/systemLogMessages/SystemLogMessageService.js";
import type { SystemLogErrorCategory, SystemLogVariant } from "../system/systemLogMessages/SystemLogMessageError.js";
import type { IListResponse } from "../system/utils/query/IQuery.js";
import type User from "../system/user/User.js";
import { memoizePerKey } from "../system/utils/memoizePerKey.js";

/**
 * The server log is administration: the same `System` read permission that gates the System and
 * Admin dashboards gates reading it, over REST and on the live log socket alike.
 */
const permissionSystemRead = PermissionService.getInstance().createPermission({
    label: "Read the core version and update state",
    type: "allow",
    schema: "System",
    actions: ["read"],
});

/** An entry a client reports about itself. */
export interface IClientLogEntry {
    message: string;
    variant: SystemLogVariant;
    source?: SystemLogSource;
    category?: SystemLogErrorCategory;
    details?: string;
}

/**
 * Permission layer over the server log: reading it (REST and the live log socket) needs `System`
 * read. Writing a client entry stays open to every authenticated user, because every client reports
 * its own errors there.
 *
 * @class SystemLogMessageResolver
 */
class SystemLogMessageResolver {
    private static instance: SystemLogMessageResolver;

    /**
     * Whether a user may read the log, decided once per user instance and not per entry: a burst of
     * entries must not resolve the roles again and again.
     */
    private _readers = new WeakMap<User, Promise<boolean>>();

    private constructor() {
        PermissionService.getInstance().register(permissionSystemRead);
    }

    public static getInstance(): SystemLogMessageResolver {
        if (!SystemLogMessageResolver.instance) {
            SystemLogMessageResolver.instance = new SystemLogMessageResolver();
        }
        return SystemLogMessageResolver.instance;
    }

    /** The latest entries of the server or client log, for a user holding `System` read. */
    public async readLogs(user: User, source?: SystemLogSource, lines: number = 200): Promise<IListResponse<ISystemLogMessage>> {
        await this._assertRead(user);
        const data = SystemLogMessageService.getInstance().readLogs(source, lines);
        return { data, length: data.length };
    }

    /**
     * The latest entries of the server and the client log merged, oldest first: what the live log
     * viewer starts with. Refused (PermissionError) unless the user may read the log.
     */
    public async readRecentLogs(user: User | undefined, lines: number = 100): Promise<ISystemLogMessage[]> {
        await this._assertRead(user);
        const service = SystemLogMessageService.getInstance();
        return [...service.readLogs("server", lines), ...service.readLogs("client", lines)]
            .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
    }

    /**
     * Hands `listener` each new log entry while the user `currentUser` names may read the log. The
     * user is asked for each entry, so a socket that authenticates late (a refreshed token after an
     * expired handshake, see NamespaceSocket) receives from then on. Returns the unsubscribe.
     */
    public subscribe(currentUser: () => User | undefined, listener: (log: ISystemLogMessage) => void): () => void {
        const onLog = (log: ISystemLogMessage) => {
            void this.canRead(currentUser()).then((allowed) => {
                if (allowed) {
                    listener(log);
                }
            });
        };
        SystemLogMessageService.getInstance().onLog(onLog);
        return () => SystemLogMessageService.getInstance().offLog(onLog);
    }

    /**
     * Whether the user may read the log (`System` read); a missing user never may. A refreshed token
     * loads a new user instance (NamespaceSocket), so a role change applies from the next refresh
     * on. Never throws and never logs, since it runs inside the log listener: when the roles cannot
     * be loaded the answer is false, and the next entry asks again.
     */
    public canRead(user: User | undefined): Promise<boolean> {
        if (!user) {
            return Promise.resolve(false);
        }
        return memoizePerKey(this._readers, user, async () => {
            const roles = await user.getRoles();
            return PermissionService.getInstance().permission(permissionSystemRead, roles).hasAccess() === true;
        }, false);
    }

    /** The read check of the log requests: throws PermissionError for a missing user and for one without `System` read. */
    private async _assertRead(user: User | undefined): Promise<void> {
        if (!user) {
            throw new PermissionError(permissionSystemRead);
        }
        PermissionService.getInstance().checkPermission(permissionSystemRead, await user.getRoles());
    }

    /** Writes an entry a client reports about itself to the client log. */
    public logClientEntry(entry: IClientLogEntry): ISystemLogMessage {
        return SystemLogMessageService.getInstance().log({
            message: entry.message,
            variant: entry.variant,
            source: entry.source ?? "client",
            category: entry.category,
            details: entry.details,
            readableOnUi: false,
        });
    }
}

export default SystemLogMessageResolver;
