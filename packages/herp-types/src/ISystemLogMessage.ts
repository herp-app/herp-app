export type SystemLogVariant = "error" | "warning" | "info" | "log";

export type SystemLogErrorCategory = "validation" | "data" | "permission" | "administration";

export type SystemLogSource = "server" | "client";

export interface ISystemLogMessage {
    id: string;
    message: string;
    category: SystemLogErrorCategory;
    variant: SystemLogVariant;
    readableOnUi: boolean;
    details?: string;
    source: SystemLogSource;
    timestamp: string;
}

export interface ISystemLogMessageClient {
    message: string;
    category?: SystemLogErrorCategory;
    variant: SystemLogVariant;
    details?: string;
    source: SystemLogSource;
    timestamp: string;
}
