/**
 * @file The rule of the command a palette entry of an app may declare: a short lowercase word the
 * search palette lists after a `/` (`/note`). The core checks it when it stores the entry, the app
 * SDK when an app declares it.
 */

/** A letter, then letters, digits and dashes, at most 24 characters in all. */
export const PALETTE_COMMAND_PATTERN = /^[a-z][a-z0-9-]{0,23}$/;

/** Whether the value is a valid command of a palette entry. */
export function isValidPaletteCommand(command: string): boolean {
    return PALETTE_COMMAND_PATTERN.test(command);
}
