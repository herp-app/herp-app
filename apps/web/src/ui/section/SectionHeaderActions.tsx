import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useSectionPortal } from "./SectionPortalContext";

type Props = {
    children: React.ReactNode;
}

export default function SectionHeaderActions(props: Props) {
    const contextPortal = useSectionPortal();
    // Only render into the panel-scoped portal. When null (inactive tab), render nothing
    // to prevent hidden tabs from stealing the global portal element.
    const portal = contextPortal;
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
