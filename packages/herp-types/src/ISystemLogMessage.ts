export type SystemLogVariant = "error" | "warning" | "info" | "success" | "log";

export type SystemLogErrorCategory = "validation" | "data" | "permission" | "administration";

export type SystemLogSource = "server" | "client";

export interface ISystemLogMessageAction {
    label: string;
    onClick: (id: string, close: () => void) => void;
}

export interface ISystemLogMessage {
    id: string;
    message: string;
    category: SystemLogErrorCategory;
    variant: SystemLogVariant;
    readableOnUi: boolean;
    details?: string;
    source: SystemLogSource;
    timestamp: string;
    /** Optional override for the toast headline. Falls back to a default per variant when omitted. */
    title?: string;
    /** Client-only. Buttons rendered in the toast. Functions are not serialized over the wire. */
    actions?: Array<ISystemLogMessageAction>;
    /** Client-only. When true the toast will not auto-dismiss; it stays until the user clicks an action or closes it. */
    requireAck?: boolean;
}

export interface ISystemLogMessageClient {
    message: string;
    category?: SystemLogErrorCategory;
    variant: SystemLogVariant;
    details?: string;
    source: SystemLogSource;
    timestamp: string;
}
