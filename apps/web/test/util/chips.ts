/**
 * @file A spec helper that reads every herp-ui chip in an element. A herp-ui Chip and a StatusChip
 * carry their variant on their root, so every chip counts, also one with a text no spec expects.
 * Buttons, badges, avatars and alerts carry a variant too, so the helper suits a part of the page
 * without them, like a list row or a feature row.
 */

/** The texts of the chips in this element, in their order. */
export const chipTextsOf = (scope: HTMLElement): Array<string> =>
    Array.from(scope.querySelectorAll("[data-variant]")).map((element) => element.textContent ?? "");
