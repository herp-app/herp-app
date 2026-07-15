import type { ISystemLogMessage, SystemLogVariant } from "herp-types";

export function randomId(): string {
    return Math.random().toString(36).substring(2) + Date.now().toString(36);
}

/**
 * Build a client-side SystemLogMessage for save / action feedback. Save and
 * action outcomes must be surfaced through the log system (SystemLogMessagesBar),
 * not the notification atom — see FormSection for the canonical usage. Pass the
 * result to `useSystemLogMessage().addMessage(...)`.
 */
export function clientMessage(input: {
    message: string;
    title?: string;
    variant?: SystemLogVariant;
    category?: ISystemLogMessage["category"];
    details?: string;
}): ISystemLogMessage {
    return {
        id: randomId(),
        title: input.title,
        message: input.message,
        category: input.category ?? "data",
        variant: input.variant ?? "success",
        readableOnUi: true,
        source: "client",
        timestamp: new Date().toISOString(),
        ...(input.details ? { details: input.details } : {}),
    };
}
