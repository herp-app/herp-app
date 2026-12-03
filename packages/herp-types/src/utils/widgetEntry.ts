/**
 * @file The check of a bundle path an app serves under its UI root: the entry of an app widget type
 * and the entry of an app's palette panel. Both become the tail of `/apps/<safeName>/ui/<entry>`.
 * The core checks it when it stores one, the app SDK when an app declares a palette entry.
 */

/** Segments of letters, digits, dot, underscore and dash, joined by single slashes. */
const ENTRY_PATTERN = /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;

/**
 * A bundle path inside the app's UI root: relative, plain characters only, no `.` or `..` segment.
 * It becomes the tail of `/apps/<safeName>/ui/<entry>?v=<version>`, so anything that could escape
 * or restart the path (a leading slash, a scheme, an escaped `%2e%2e` the browser decodes) or end it
 * (`?`, `#`) is refused at authoring time rather than resolved to a surprise at load time.
 */
export function isValidWidgetEntry(entry: string): boolean {
    if (!ENTRY_PATTERN.test(entry)) {
        return false;
    }
    return entry.split("/").every((segment) => segment !== "." && segment !== "..");
}
