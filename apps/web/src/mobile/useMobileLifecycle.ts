import { useEffect } from "react";
import { useStore } from "jotai";
import { useQueryClient } from "@tanstack/react-query";
import { getFreshAccessToken } from "../utils/tokenManager";
import { reconnectSockets } from "../utils/socket/useSocketConnection";
import { modalStackAtom } from "../app/modal/modalStore";
import type { FormCloseRef } from "../components/forms/formHelper/FormWindowCloseHandler";
import type { PageBridge } from "./bridge/pageBridge";

/**
 * @file Lifecycle of the mobile entry: keeps the access token fresh while the page is visible,
 * reconnects sockets and refetches after the shell's `resume`, and handles the shell's `back`
 * (top modal first, then the screen's close); the task bar's `pressButton` / `viewport` are left
 * to the task screen.
 */

/** Interval of the keep-fresh check while the page is visible. */
export const KEEP_FRESH_TICK_MS = 5_000;
/** A token with less validity left is renewed: with the tick, 20–25 s before it expires. */
export const KEEP_FRESH_MIN_VALIDITY_MS = 25_000;

type Options = {
    bridge: Pick<PageBridge, "post" | "subscribe">;
    /** The task form's close guard (unsaved changes); absent on screens without a form. */
    closeRef?: React.RefObject<FormCloseRef | null>;
};

/**
 * The page's side of the shell lifecycle.
 *
 * - `resume`: a fresh token first (sockets authenticate with it), then every socket reconnects and
 *   every query refetches — the phone may have slept for hours.
 * - `back`: closes the top modal (its `canClose` guard may veto), else leaves the screen through
 *   the form's unsaved-changes guard and posts `close`.
 * - Keep-fresh: while the page is visible the token is renewed shortly before it expires, so the
 *   sockets (token-change signal) and the media cookie (refresh handler) never go stale.
 */
export default function useMobileLifecycle({ bridge, closeRef }: Options): void {
    const store = useStore();
    const queryClient = useQueryClient();

    useEffect(() => bridge.subscribe((event) => {
        if (event.type === "resume") {
            void (async () => {
                await getFreshAccessToken();
                reconnectSockets();
                await queryClient.invalidateQueries();
            })();
            return;
        }
        // The task bar's events belong to the task screen.
        if (event.type !== "back") return;

        const stack = store.get(modalStackAtom);
        const top = stack[stack.length - 1];
        if (top) {
            void (async () => {
                const ok = await top.canClose?.();
                if (ok !== false) top.onClose?.();
            })();
            return;
        }
        const close = () => {
            bridge.post({ type: "close" });
        };
        const form = closeRef?.current;
        if (form) form.onClose(close);
        else close();
    }), [bridge, closeRef, store, queryClient]);

    useEffect(() => {
        let timer: ReturnType<typeof setInterval> | undefined;
        const stop = () => {
            if (timer !== undefined) clearInterval(timer);
            timer = undefined;
        };
        const start = () => {
            if (timer !== undefined) return;
            timer = setInterval(() => {
                void getFreshAccessToken(KEEP_FRESH_MIN_VALIDITY_MS);
            }, KEEP_FRESH_TICK_MS);
        };
        const onVisibility = () => {
            if (document.visibilityState === "visible") start();
            else stop();
        };
        onVisibility();
        document.addEventListener("visibilitychange", onVisibility);
        return () => {
            document.removeEventListener("visibilitychange", onVisibility);
            stop();
        };
    }, []);
}
