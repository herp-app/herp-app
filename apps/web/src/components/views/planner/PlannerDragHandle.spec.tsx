import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { DndContext, useDndContext } from "@dnd-kit/core";
import { useRef } from "react";
import type { ReactElement } from "react";
import PlannerDragHandle, { usePlannerDragStart } from "./PlannerDragHandle";

/**
 * @file Tests that the drag handle gives dnd-kit the card around it as the dragged node. The handle
 * sits inside the card, so on the first mount its own effects run before the card gets its ref.
 * Without the node dnd-kit can not measure the card, the overlay does not follow the pointer and
 * no drop target is found. The handle also hands its start of a drag to the card, so the whole card
 * starts it, and takes it back when it goes away (selection mode, no actions).
 */

let nodeOf: (() => HTMLElement | null | undefined) | undefined;
let hasStart: (() => boolean) | undefined;

// Reads the node dnd-kit holds for the handle id.
function Probe(): null {
    const { draggableNodes } = useDndContext();
    nodeOf = () => draggableNodes.get("card:Job.1")?.node.current;
    return null;
}

function Card({ withHandle = true }: { withHandle?: boolean }): ReactElement {
    const cardRef = useRef<HTMLDivElement>(null);
    const start = usePlannerDragStart();
    hasStart = () => !!start.startRef.current;
    return <div ref={cardRef} data-testid="card" onPointerDown={start.onPointerDown}>
        {withHandle && <PlannerDragHandle id="card:Job.1" data={{ type: "card", hids: ["Job.1"] }} nodeRef={cardRef} startRef={start.startRef} className="handle" />}
        title
    </div>;
}

afterEach(() => {
    cleanup();
    nodeOf = undefined;
    hasStart = undefined;
});

describe("PlannerDragHandle", () => {

    it("gives dnd-kit the card around it as the dragged node on the first mount", () => {
        const { getByTestId } = render(<DndContext><Card /><Probe /></DndContext>);
        expect(nodeOf?.()).toBe(getByTestId("card"));
    });

    it("hands its start of a drag to the card and takes it back when it goes away", () => {
        const { rerender } = render(<DndContext><Card /></DndContext>);
        expect(hasStart?.()).toBe(true);
        rerender(<DndContext><Card withHandle={false} /></DndContext>);
        expect(hasStart?.()).toBe(false);
    });
});
