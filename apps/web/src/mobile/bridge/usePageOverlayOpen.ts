import { useEffect, useState } from "react";
import { hasOpenOverlay } from "./barCoverage";

/**
 * @file `usePageOverlayOpen`: whether a portalled page overlay (dialog, record modal, popover,
 * menu, autocomplete list) is open — watched on `<body>`, where MUI portals mount. The shell's
 * task bar floats above all web content, so it steps aside while one is open.
 */

/** True while an overlay portalled into `<body>` is open (see `PAGE_OVERLAY_SELECTOR`). */
export default function usePageOverlayOpen(): boolean {
    const [open, setOpen] = useState(() => (typeof document === "undefined" ? false : hasOpenOverlay(document.body)));

    useEffect(() => {
        const body = document.body;
        const update = () => setOpen(hasOpenOverlay(body));
        update();
        // Portals mount and unmount as direct children of <body>; a kept-mounted Modal only
        // toggles its class.
        const observer = new MutationObserver(update);
        observer.observe(body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
        return () => observer.disconnect();
    }, []);

    return open;
}
