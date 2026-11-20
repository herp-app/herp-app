// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { useState } from "react";
import { CardActionsProvider, EmbeddedViewActionsScope } from "./CardActions";
import { useSectionPortal } from "./SectionPortalContext";

/**
 * @file Spec of where an embedded view puts its action buttons: into the header of the card it sits
 * in, else into a row of its own above it; a view nested deeper (a display inside the view) does not
 * reach the outer card.
 */

function PortalTarget() {
    const target = useSectionPortal();
    return <span data-target={target ? target.dataset.name ?? "own-row" : "none"} />;
}

function Card({ children }: { children: React.ReactNode }) {
    const [host, setHost] = useState<HTMLElement | null>(null);
    return <section>
        <span data-name="card-header" ref={setHost} />
        <CardActionsProvider container={host}>{children}</CardActionsProvider>
    </section>;
}

afterEach(cleanup);

describe("EmbeddedViewActionsScope", () => {
    it("portals into the card header of the card around it", () => {
        const { container } = render(<Card><EmbeddedViewActionsScope><PortalTarget /></EmbeddedViewActionsScope></Card>);
        expect(container.querySelector("[data-target]")?.getAttribute("data-target")).toBe("card-header");
    });

    it("keeps a row of its own above the view outside a card", () => {
        const { container } = render(<EmbeddedViewActionsScope><PortalTarget /></EmbeddedViewActionsScope>);
        expect(container.querySelector("[data-target]")?.getAttribute("data-target")).toBe("own-row");
    });

    it("does not hand the card header on to a view nested inside the view", () => {
        const { container } = render(<Card>
            <EmbeddedViewActionsScope>
                <EmbeddedViewActionsScope><PortalTarget /></EmbeddedViewActionsScope>
            </EmbeddedViewActionsScope>
        </Card>);
        expect(container.querySelector("[data-target]")?.getAttribute("data-target")).toBe("own-row");
    });
});
