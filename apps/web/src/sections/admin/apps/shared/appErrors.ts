import Axios from "axios";

/**
 * @file The text of a failed request, as the app admin pages show it in an alert.
 */

/**
 * The message of the server answer, else the message of the error itself (a network error), else
 * the fallback for anything that is no error.
 */
export function messageOf(error: unknown, fallback: string): string {
    if (Axios.isAxiosError(error)) {
        return (error.response?.data as { message?: string } | undefined)?.message ?? error.message;
    }
    return error instanceof Error ? error.message : fallback;
}
