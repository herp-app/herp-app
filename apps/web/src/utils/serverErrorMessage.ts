/**
 * @file The UI text of a failed request, translated by one rule: the system-log interceptor (the
 * log bar) and every place that shows the same refusal inline (a workflow menu button's tooltip)
 * say the same words.
 */

/** The slice of the api's error answer (api `errorHandling`) the UI text is built from. */
interface IServerErrorAnswer {
    message?: unknown;
    category?: unknown;
    errorText?: unknown;
    path?: unknown;
}

/**
 * The translated text of a failed request: a ValidationError's `errorText` with its field path —
 * only the errorText is a reusable UI string, the composed message differs per path and schema —
 * else the answer's `message`, else the request error's own message (a network error).
 */
export function serverErrorMessage(error: unknown, translate: (text: string) => string): string {
    const failed = error as { message?: unknown; response?: { data?: IServerErrorAnswer | null } } | null | undefined;
    const data = failed?.response?.data;
    const errorText = typeof data?.errorText === "string" ? data.errorText : undefined;
    if (data?.category === "validation" && errorText) {
        const path = Array.isArray(data.path) ? data.path.join(".") : undefined;
        return `${translate(errorText)}${path ? ` [${path}]` : ""}`;
    }
    const message = typeof data?.message === "string" ? data.message
        : typeof failed?.message === "string" ? failed.message
            : undefined;
    return translate(message ?? "An unknown error occurred");
}
