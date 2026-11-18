import "../index.css";
import "herp-ui/styles.css";
import "@fontsource/roboto/300.css";
import "@fontsource/roboto/400.css";
import "@fontsource/roboto/500.css";
import "@fontsource/roboto/700.css";
import { createRoot } from "react-dom/client";
import { MOBILE_SCREEN_KINDS } from "herp-types/utils";
import { createPageBridge } from "./bridge/pageBridge";
import { installLinkGuard } from "./bridge/useLinkGuard";

/**
 * @file Entry script of `/mobile.html`: sets herp-ui's touch density, creates the page bridge,
 * installs the link guard, posts `ready`, then loads the mobile app once the shell's `init` arrived
 * (in dev without a shell, the dev shell stands in).
 */

/**
 * Entry of `/mobile.html`, the page the phone shell shows in its WebView.
 *
 * Kept small on purpose: the bridge, the link guard and `ready` go out before the app bundle
 * loads, so the shell's `ready` timeout only measures whether this server has the page at all.
 * The app follows once both the bundle and the shell's `init` are there.
 */
async function boot(): Promise<void> {
    // Touch density for herp-ui: taller controls and 16px input text, below which iOS zooms into
    // a focused input. Set before anything renders, so no control is laid out compact first.
    document.documentElement.dataset.density = "comfortable";

    const bridge = createPageBridge();
    installLinkGuard((url) => {
        bridge.post({ type: "openExternal", url });
    });

    let reloadRequested = false;
    // A chunk of this build is gone (the server was updated under the open page).
    window.addEventListener("vite:preloadError", () => {
        if (reloadRequested) return;
        reloadRequested = true;
        bridge.post({ type: "error", code: "reloadRequired" });
    });

    // Dev without a phone: a stand-in shell answering from the desktop session. Dead code in a
    // production build, so the module is not even emitted there.
    if (import.meta.env.DEV && !window.ReactNativeWebView) {
        const { installDevShell } = await import("./bridge/devShell");
        installDevShell();
    }

    bridge.post({ type: "ready", screens: [...MOBILE_SCREEN_KINDS], features: [] });

    try {
        const [init, app] = await Promise.all([bridge.init, import("./MobileApp")]);
        app.startMobileSession(bridge, init);
        const container = document.getElementById("root");
        if (!container) throw new Error("#root is missing");
        createRoot(container).render(<app.default bridge={bridge} init={init} />);
    } catch (error) {
        if (reloadRequested) return;
        bridge.post({ type: "error", code: "bootFailed", message: error instanceof Error ? error.message : String(error) });
    }
}

void boot();
