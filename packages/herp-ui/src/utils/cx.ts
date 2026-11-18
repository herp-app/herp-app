/**
 * @file Joins CSS Module class names, skipping falsy entries, so components can combine their own
 * classes with conditional ones and a caller's `className` without a dependency like `clsx`.
 */

export type ClassNameValue = string | false | null | undefined;

/** `cx(styles.root, isOpen && styles.open, className)` → `"root open custom"`. */
export function cx(...classNames: ClassNameValue[]): string {
    return classNames.filter(Boolean).join(" ");
}
