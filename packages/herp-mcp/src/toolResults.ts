/**
 * @file The results an MCP tool of a herp app answers with: data as JSON text, and a failed run as
 * a tool error. A failed call to herp comes back with the core's own reason. Only texts are read
 * out of an error, so the key and the signature of the failed call never reach the client.
 */

export type ToolResult = {
    content: Array<{ type: "text"; text: string }>;
    isError?: boolean;
};

/** The data as the JSON text of a tool answer. */
export function textResult(data: unknown): ToolResult {
    return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
}

/** A non-empty text out of a response body, or nothing for any other value. */
function textOf(value: unknown): string | undefined {
    return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

/** A field path of the core as text: its parts joined by dots. Nothing for another value. */
function pathOf(value: unknown): string | undefined {
    if (!Array.isArray(value)) return textOf(value);
    const parts = value.filter((part) => typeof part === "string" || typeof part === "number");
    return parts.length > 0 ? parts.join(".") : undefined;
}

/**
 * What herp answered to a failed call: the status with `message`, `errorText`, `path` and `reason`
 * of the response body, each only when the message does not already hold it. Nothing when the error
 * has no response.
 */
function coreAnswerOf(error: unknown): string | undefined {
    const response = (error as { response?: { status?: unknown; data?: unknown } } | null | undefined)?.response;
    if (!response || typeof response.status !== "number") return undefined;
    const body = response.data && typeof response.data === "object" ? response.data as Record<string, unknown> : {};
    const message = textOf(body.message);
    const errorText = textOf(body.errorText);
    const path = pathOf(body.path);
    const reason = textOf(body.reason);

    const texts = [message, errorText && !message?.includes(errorText) ? errorText : undefined].filter((text) => text !== undefined);
    const details = [
        path && !message?.includes(path) ? `path: ${path}` : undefined,
        reason && !message?.includes(reason) ? `reason: ${reason}` : undefined,
    ].filter((detail) => detail !== undefined);

    const head = `herp answered HTTP ${response.status}`;
    if (texts.length === 0 && details.length === 0) return `${head}.`;
    return `${head}${texts.length > 0 ? `: ${texts.join(" — ")}` : ""}${details.length > 0 ? ` (${details.join("; ")})` : ""}`;
}

/**
 * The tool error for a failed run. Only texts are read out of the error. The error itself is never
 * passed on or logged: the config of a failed call holds the key and the signature.
 */
export function errorResult(error: unknown): ToolResult {
    const message = coreAnswerOf(error) ?? (error instanceof Error ? error.message : String(error));
    return { content: [{ type: "text", text: `Error: ${message}` }], isError: true };
}
