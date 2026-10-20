import { useEffect, useState } from "react";
import { coveredInset } from "./barCoverage";

/**
 * @file `useCoveredInset`: turns the shell's `viewport.bottomInset` (measured from the WebView's
 * bottom edge, keyboard under the bar included) into the CSS px it covers of the visible page,
 * following the visual viewport as the keyboard comes and goes.
 */

/** The visible viewport's height in layout CSS px (zoom accounted for). */
function visibleHeight(): number {
    const viewport = window.visualViewport;
    return viewport ? viewport.height * viewport.scale : window.innerHeight;
}

/** CSS px of the visible page the shell covers at the bottom (see `coveredInset`). */
export default function useCoveredInset(bottomInset: number): number {
    const [covered, setCovered] = useState(() => coveredInset(bottomInset, window.innerHeight, visibleHeight()));

    useEffect(() => {
        const update = () => setCovered(coveredInset(bottomInset, window.innerHeight, visibleHeight()));
        update();
        if (bottomInset <= 0) return undefined;
        const viewport = window.visualViewport;
        window.addEventListener("resize", update);
        viewport?.addEventListener("resize", update);
        return () => {
            window.removeEventListener("resize", update);
            viewport?.removeEventListener("resize", update);
        };
    }, [bottomInset]);

    return covered;
}
