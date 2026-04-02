import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useSectionPortal } from "./SectionPortalContext";

type Props = {
    children: React.ReactNode;
}

export default function SectionHeaderActions(props: Props) {
    const contextPortal = useSectionPortal();
    // Fall back to global portal for non-panel contexts (e.g. admin sections without tabs)
    const portal = contextPortal ?? document.getElementById("section-header-actions");
    const elRef = useRef<HTMLDivElement>(document.createElement("div"));

    useEffect(() => {
        const el = elRef.current;
        if (portal) {
            portal.appendChild(el);
        }
        return () => {
            if (portal && el.parentNode === portal) {
                portal.removeChild(el);
            }
        };
    }, [portal]);

    if (!portal) return null;
    return createPortal(props.children, elRef.current);
}
