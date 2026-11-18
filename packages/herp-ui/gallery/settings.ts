import * as React from "react";

/**
 * @file Toolbar settings of the herp-ui gallery — theme (light, dark, side by side) and density
 * (compact, comfortable): their options, how they are remembered in localStorage, and how they land
 * on <html> as the `data-theme` / `data-density` attributes the tokens switch on. Also the pane
 * theme context, through which a section learns which theme its pane renders (side by side shows
 * every section once per theme).
 */

/** The theme choice of the toolbar; `split` renders a light and a dark pane next to each other. */
export type GalleryTheme = "light" | "dark" | "split";

/** `compact` is the desktop default (no attribute), `comfortable` the touch density. */
export type GalleryDensity = "compact" | "comfortable";

export interface GallerySettings {
    readonly theme: GalleryTheme;
    readonly density: GalleryDensity;
}

/** The theme one pane renders in. */
export type PaneTheme = "light" | "dark";

export interface SettingOption<T extends string> {
    readonly value: T;
    readonly label: string;
}

export const THEME_OPTIONS: ReadonlyArray<SettingOption<GalleryTheme>> = [
    { value: "light", label: "Light" },
    { value: "dark", label: "Dark" },
    { value: "split", label: "Side by side" },
];

export const DENSITY_OPTIONS: ReadonlyArray<SettingOption<GalleryDensity>> = [
    { value: "compact", label: "Compact (desktop)" },
    { value: "comfortable", label: "Comfortable (touch)" },
];

export const DEFAULT_SETTINGS: GallerySettings = { theme: "light", density: "compact" };

const STORAGE_KEY = "herp-ui-gallery:settings";

export function isGalleryTheme(value: unknown): value is GalleryTheme {
    return THEME_OPTIONS.some((option) => option.value === value);
}

export function isGalleryDensity(value: unknown): value is GalleryDensity {
    return DENSITY_OPTIONS.some((option) => option.value === value);
}

/**
 * The remembered settings, or the defaults when nothing (valid) is stored. Storage access can throw
 * (private mode, blocked site data), which simply means "nothing remembered".
 */
export function loadSettings(): GallerySettings {
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw) {
            return DEFAULT_SETTINGS;
        }
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed !== "object" || parsed === null) {
            return DEFAULT_SETTINGS;
        }
        const theme = "theme" in parsed ? parsed.theme : undefined;
        const density = "density" in parsed ? parsed.density : undefined;
        return {
            theme: isGalleryTheme(theme) ? theme : DEFAULT_SETTINGS.theme,
            density: isGalleryDensity(density) ? density : DEFAULT_SETTINGS.density,
        };
    } catch {
        return DEFAULT_SETTINGS;
    }
}

/** Remembers the settings; when storage is unavailable the choice is just not kept. */
export function saveSettings(settings: GallerySettings): void {
    try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
        // Storage blocked or full: the gallery works the same, it only forgets the choice.
    }
}

/**
 * Puts the settings on <html>. Side by side leaves `data-theme` off — the page chrome then shows the
 * `:root` (light) tokens, and each pane sets its own `data-theme`. Compact leaves `data-density`
 * off, exactly like the desktop app.
 */
export function applySettingsToDocument(settings: GallerySettings, root: HTMLElement = document.documentElement): void {
    if (settings.theme === "split") {
        delete root.dataset.theme;
    } else {
        root.dataset.theme = settings.theme;
    }
    if (settings.density === "compact") {
        delete root.dataset.density;
    } else {
        root.dataset.density = settings.density;
    }
}

/** The theme of the pane a section renders in. */
export const PaneThemeContext = React.createContext<PaneTheme>("light");

export function usePaneTheme(): PaneTheme {
    return React.useContext(PaneThemeContext);
}
