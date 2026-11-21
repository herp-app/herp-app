import { useEffect, useRef, useState } from "react";
import { AppState, type AppStateStatus } from "react-native";
import { useLatest } from "./useLatest";

/**
 * @file useForeground hook: tracks AppState foreground/background and calls background and
 * foreground handlers (with the time spent in the background).
 */

export interface IForegroundHandlers {
    /** The app left the foreground. */
    onBackground?: () => void;
    /** Back in the foreground after `backgroundMs` in the background. */
    onForeground?: (backgroundMs: number) => void;
}

/**
 * Tracks the app's foreground state. The app is `inactive` in the iOS app switcher or under a
 * system sheet, for example. That does not count as background. Sockets only close on `background`.
 * Returns whether the app is in the foreground.
 */
export function useForeground(handlers: IForegroundHandlers = {}): boolean {
    const [foreground, setForeground] = useState(AppState.currentState !== "background");
    const handlersRef = useLatest(handlers);
    const backgroundSince = useRef<number | undefined>(undefined);

    useEffect(() => {
        const onChange = (state: AppStateStatus) => {
            if (state === "background") {
                if (backgroundSince.current !== undefined) return;
                backgroundSince.current = Date.now();
                setForeground(false);
                handlersRef.current.onBackground?.();
                return;
            }
            if (state !== "active" || backgroundSince.current === undefined) return;
            const backgroundMs = Math.max(0, Date.now() - backgroundSince.current);
            backgroundSince.current = undefined;
            setForeground(true);
            handlersRef.current.onForeground?.(backgroundMs);
        };
        const subscription = AppState.addEventListener("change", onChange);
        return () => subscription.remove();
    }, [handlersRef]);

    return foreground;
}
