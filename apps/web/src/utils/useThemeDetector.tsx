import { useEffect, useState, useSyncExternalStore } from "react";

/**
 * @file The colour mode of the app: the person's own choice from the user menu (light, dark or
 * system), else the operating system's setting (`prefers-color-scheme`); "system" clears the choice. The choice is kept per browser in
 * localStorage and shared across open tabs; a module store rather than an atom, because the theme is
 * read above the session's jotai store (Initializer) and set inside it (UserMenu).
 */

export type ColorMode = "light" | "dark";
/** What the user menu offers: a fixed mode, or follow the operating system (the default). */
export type ColorModePreference = ColorMode | "system";

const STORAGE_KEY = "herp.colorMode";
const listeners = new Set<() => void>();

function readStored(): ColorMode | null {
    try {
        const value = localStorage.getItem(STORAGE_KEY);
        return value === "light" || value === "dark" ? value : null;
    } catch {
        return null;
    }
}

let stored: ColorMode | null = readStored();

function notify(): void {
    listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    // Another tab changed the choice.
    const onStorage = (event: StorageEvent) => {
        if (event.key !== STORAGE_KEY) return;
        stored = readStored();
        listener();
    };
    window.addEventListener("storage", onStorage);
    return () => {
        listeners.delete(listener);
        window.removeEventListener("storage", onStorage);
    };
}

/** Keep the person's choice (this browser) and switch the app to it; "system" clears the choice. */
export function setColorModePreference(mode: ColorModePreference): void {
    stored = mode === "system" ? null : mode;
    try {
        if (stored) localStorage.setItem(STORAGE_KEY, stored);
        else localStorage.removeItem(STORAGE_KEY);
    } catch {
        /* storage blocked: the choice lasts until reload */
    }
    notify();
}

/** The person's choice in the user menu: light, dark, or "system" while nothing is stored. */
export const useColorModePreference = (): ColorModePreference =>
    useSyncExternalStore(subscribe, () => stored ?? "system", () => "system");

/** Whether the app shows dark: the person's choice, else the operating system's setting. */
export const useThemeDetector = (): boolean => {
    const getSystemDark = () => window.matchMedia("(prefers-color-scheme: dark)").matches;
    const [systemDark, setSystemDark] = useState(getSystemDark());
    const preference = useSyncExternalStore(subscribe, () => stored, () => null);

    useEffect(() => {
        const darkThemeMq = window.matchMedia("(prefers-color-scheme: dark)");
        const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
        darkThemeMq.addEventListener("change", onChange);
        return () => darkThemeMq.removeEventListener("change", onChange);
    }, []);

    return preference ? preference === "dark" : systemDark;
};
