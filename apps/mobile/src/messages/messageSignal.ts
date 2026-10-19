import type { IWorkflowMessageSignal } from "herp-types";

/**
 * @file Show-message signals on `/events/workflowMessage` (plan §5 "Messages"). The server already
 * delivers only the events addressed to this user or one of their roles (EventLogResolver guard),
 * so the shell only validates the shape. Pure module.
 */

export const WORKFLOW_MESSAGE_SOURCE = "workflowMessage";
export const WORKFLOW_MESSAGE_ACTION = "message";
/** Longest message text the banner shows. */
export const MAX_MESSAGE_LENGTH = 500;

const LEVELS: ReadonlyArray<IWorkflowMessageSignal["level"]> = ["info", "success", "warning", "error"];

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clip(value: string, max: number): string {
    const chars = Array.from(value.trim());
    return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : chars.join("");
}

/** The signal of one `log` event, or undefined when it is none. */
export function parseWorkflowMessageEvent(raw: unknown): IWorkflowMessageSignal | undefined {
    if (!isRecord(raw)) return undefined;
    const source = raw.source;
    if (!Array.isArray(source) || source[0] !== WORKFLOW_MESSAGE_SOURCE) return undefined;
    if (raw.action !== WORKFLOW_MESSAGE_ACTION) return undefined;
    const payload = raw.payload;
    if (!isRecord(payload) || !isRecord(payload.data)) return undefined;
    const { recipient, message, level, title } = payload.data;
    if (typeof recipient !== "string" || recipient.length === 0) return undefined;
    if (typeof message !== "string" || message.trim().length === 0) return undefined;
    if (typeof level !== "string" || !LEVELS.includes(level as IWorkflowMessageSignal["level"])) return undefined;
    return {
        recipient,
        message: clip(message, MAX_MESSAGE_LENGTH),
        level: level as IWorkflowMessageSignal["level"],
        ...(typeof title === "string" && title.trim().length > 0 ? { title: clip(title, 120) } : {}),
    };
}
