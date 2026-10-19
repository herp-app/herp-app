import React from "react";

/**
 * @file Optional override of `goToContent`: a surface without tabs (the mobile entry) provides a
 * function here to decide itself how a content link opens; without one, desktop tab navigation
 * applies.
 */

/** Where `goToContent` places the record on desktop. */
export type ContentNavigationTarget = "sameTab" | "newTab" | "newPane";

export type ContentNavigationOptions = {
    target?: ContentNavigationTarget;
    focus?: boolean;
};

/**
 * Replaces the tab-based record navigation of `goToContent` for a surface without tabs. The
 * mobile entry sets it to hand the record to the shell (`navigate` bridge message) instead of
 * opening a tab that does not exist there.
 */
export type ContentNavigationOverride = (contentId: string, opts?: ContentNavigationOptions) => void | Promise<void>;

/** Undefined (the default) keeps the desktop tab navigation. */
export const ContentNavigationContext = React.createContext<ContentNavigationOverride | undefined>(undefined);
ContentNavigationContext.displayName = "ContentNavigationContext";
