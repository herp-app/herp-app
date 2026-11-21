/**
 * @file The text of a caught value. A `catch` gets `unknown`, so every place that logs or reports
 * a failure needs the same small check. It lives here once.
 */

/** The message of an Error, or the value as text when something else was thrown. */
export function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
