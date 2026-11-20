import React, { useContext } from "react";
import { ScopedSectionActions } from "./ScopedSectionActions";
import { SectionPortalProvider } from "./SectionPortalContext";

/**
 * @file The header of a layout card as the place for the action buttons of a view embedded in it: a
 * dashboard card "Interesting inquiries" shows the view's "Inquiries board" button beside its title
 * instead of a row above the list (designer, 2026-11-20). Outside a card an embedded view keeps its
 * own row (`ScopedSectionActions`). A view nested inside the embedded view does not reach the card.
 */

/** `undefined`: not inside a card; else the card header's portal element (null until mounted). */
const CardActionsContext = React.createContext<HTMLElement | null | undefined>(undefined);

/** Offers a card header's element to the views embedded in the card's content. */
export function CardActionsProvider({ container, children }: { container: HTMLElement | null | undefined; children: React.ReactNode }) {
    return <CardActionsContext.Provider value={container}>{children}</CardActionsContext.Provider>;
}

/** Where an embedded view's action buttons go: the card header around it, else a row of its own. */
export function EmbeddedViewActionsScope({ children }: { children: React.ReactNode }) {
    const cardHeader = useContext(CardActionsContext);
    // Whatever sits inside this view is out of the card's reach.
    const content = <CardActionsProvider container={undefined}>{children}</CardActionsProvider>;
    if (cardHeader !== undefined) {
        return <SectionPortalProvider container={cardHeader}>{content}</SectionPortalProvider>;
    }
    return <ScopedSectionActions>{content}</ScopedSectionActions>;
}
