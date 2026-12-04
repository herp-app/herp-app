import Axios from "axios";

/**
 * @file The text of a failed request, as the app admin pages show it in an alert, and the parts of
 * a refusal that lists one problem per line ("<head>\n- <line>\n- <line>").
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

/** A refusal split into its first line and the problems listed below it. */
interface IAppRefusal {
    head: string;
    lines: Array<string>;
}

/** How the api starts each problem of a listed refusal. */
const LINE_START = "\n- ";

/**
 * The head and the lines of a refusal. The api lists the problems of a refused plan or of invalid
 * configurations below a head, one per line. A message without such lines is all head.
 */
export function refusalOf(message: string): IAppRefusal {
    const [head = "", ...lines] = message.split(LINE_START);
    return { head, lines };
}
