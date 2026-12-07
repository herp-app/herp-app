import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { ViewTypeTilePreview } from "./ViewTypeTilePreview";

/**
 * @file Pins the schematic picture of every view type in the view type chooser.
 * Each view type has its own drawing. The test reads how many shapes the drawing has
 * and where they sit, so a swapped or changed drawing is seen.
 */

type Kind = Parameters<typeof ViewTypeTilePreview>[0]["kind"];

interface Drawing {
    rects: number;
    lines: number;
    groups: number;
    /** Every x position a rect starts at, each one once, sorted. */
    xs: number[];
    /** Every y position a rect starts at, each one once, sorted. */
    ys: number[];
}

const DRAWINGS: Record<Kind, Drawing> = {
    // A header row with four columns and four data rows under it.
    table: {
        rects: 22,
        lines: 4,
        groups: 4,
        xs: [4, 8, 50, 92, 134],
        ys: [4, 8, 28, 42, 56, 70],
    },
    // Three columns with three cards each.
    kanban: {
        rects: 16,
        lines: 0,
        groups: 3,
        xs: [4, 10, 14, 60, 64, 110, 114],
        ys: [4, 10, 14, 20, 42, 64],
    },
    // Two rows with four cards each.
    cardList: {
        rects: 41,
        lines: 0,
        groups: 8,
        xs: [4, 8, 12, 45, 49, 82, 86, 119, 123],
        ys: [4, 12, 17, 25, 31, 37, 54, 59, 67, 73, 79],
    },
    // A narrow list with four items on the left and the wide record pane on the right.
    listDetail: {
        rects: 20,
        lines: 0,
        groups: 4,
        xs: [4, 8, 12, 58, 64],
        ys: [4, 10, 14, 16, 20, 30, 34, 38, 40, 46, 50, 54, 58, 60, 66, 70, 74, 80],
    },
    // A backlog with three cards on the left, then four days with a bar and their cards.
    planner: {
        rects: 27,
        lines: 0,
        groups: 4,
        xs: [4, 8, 11, 42, 45, 70, 73, 98, 101, 126, 129],
        ys: [4, 10, 14, 16, 22, 32, 38, 48, 54, 70],
    },
    // A header row, then five day columns with entries at different times.
    calendar: {
        rects: 13,
        lines: 0,
        groups: 5,
        xs: [4, 8, 11, 37, 40, 66, 69, 95, 98, 124, 127],
        ys: [4, 8, 20, 24, 28, 36, 44, 52, 60],
    },
};

const KINDS = Object.keys(DRAWINGS) as Kind[];

function uniqueSorted(values: number[]): number[] {
    return Array.from(new Set(values)).sort((a, b) => a - b);
}

function drawingOf(svg: SVGElement): Drawing {
    const rects = Array.from(svg.querySelectorAll("rect"));
    return {
        rects: rects.length,
        lines: svg.querySelectorAll("line").length,
        groups: svg.querySelectorAll("g").length,
        xs: uniqueSorted(rects.map((rect) => Number(rect.getAttribute("x")))),
        ys: uniqueSorted(rects.map((rect) => Number(rect.getAttribute("y")))),
    };
}

function renderPreview(kind: Kind): SVGElement {
    const { container } = render(<ViewTypeTilePreview kind={kind} />);
    const svg = container.querySelector("svg");
    if (!svg) throw new Error(`no svg for ${kind}`);
    return svg;
}

afterEach(cleanup);

describe("ViewTypeTilePreview view types", () => {
    it.each(KINDS)("draws the schematic of %s", (kind) => {
        expect(drawingOf(renderPreview(kind))).toEqual(DRAWINGS[kind]);
    });

    it.each(KINDS)("draws %s on the shared 160 x 100 canvas with one outer frame", (kind) => {
        const svg = renderPreview(kind);

        expect(svg.getAttribute("viewBox")).toBe("0 0 160 100");
        const frame = svg.querySelector("rect");
        expect(frame?.getAttribute("x")).toBe("4");
        expect(frame?.getAttribute("y")).toBe("4");
        expect(frame?.getAttribute("width")).toBe("152");
        expect(frame?.getAttribute("height")).toBe("92");
        expect(frame?.getAttribute("fill")).toBe("none");
    });

    it("gives every view type a different picture", () => {
        const pictures = KINDS.map((kind) => {
            const html = renderPreview(kind).innerHTML;
            cleanup();
            return html;
        });

        expect(new Set(pictures).size).toBe(KINDS.length);
    });
});
