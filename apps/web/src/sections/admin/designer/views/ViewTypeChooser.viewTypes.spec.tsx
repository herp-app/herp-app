import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import ViewTypeChooser, { ViewTypeTileGrid } from "./ViewTypeChooser";

/**
 * @file Pins the tiles of the view type chooser. It checks which tiles exist, their order,
 * title, description and picture, what a click on a tile reports and which tile is marked
 * as the current one. It also checks the chooser in the modal.
 */

// The translation stand-in puts the text in brackets. So the test sees which texts are translated.
const { tr } = vi.hoisted(() => ({ tr: (text: string) => `[${text}]` }));

vi.mock("../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{tr(children)}</>,
    t: tr,
    useT: () => tr,
}));

// The modal stand-in shows its label and content while it is open.
vi.mock("../../../../app/modal/Modal", () => ({
    Modal: ({ open, label, children }: { open: boolean; label: string; children: ReactNode }) => (
        open ? <div role="dialog" aria-label={label}>{children}</div> : null
    ),
}));

type Kind = Parameters<Parameters<typeof ViewTypeTileGrid>[0]["onSelect"]>[0];

interface Tile {
    kind: Kind;
    title: string;
    description: string;
    /** Number of rect, line and g elements in the picture of the tile. */
    shapes: { rects: number; lines: number; groups: number };
}

// The tiles in the order the chooser shows them.
const TILES: Tile[] = [
    {
        kind: "table",
        title: "Table",
        description: "Rows + columns. Sortable headers, optional pagination, optional filter bar.",
        shapes: { rects: 22, lines: 4, groups: 4 },
    },
    {
        kind: "kanban",
        title: "Kanban",
        description: "Cards grouped into columns. Drag to reorder; pick which enumeration field drives columns.",
        shapes: { rects: 16, lines: 0, groups: 3 },
    },
    {
        kind: "cardList",
        title: "Card List",
        description: "A flat, paginated grid of cards rendered by a Display. Configurable column count, filter, sort and pagination.",
        shapes: { rects: 41, lines: 0, groups: 8 },
    },
    {
        kind: "listDetail",
        title: "List and detail",
        description: "A list beside the record it opens. Each item is drawn by a Display; a click shows the record in the pane next to the list.",
        shapes: { rects: 20, lines: 0, groups: 4 },
    },
    {
        kind: "planner",
        title: "Planner",
        description: "Cards on days over several weeks, with a backlog. Drag to plan; a bar per day shows the sum against a limit.",
        shapes: { rects: 27, lines: 0, groups: 4 },
    },
    {
        kind: "calendar",
        title: "Calendar",
        description: "Entries in a month, week, day or agenda, from a date range or date fields. Drag to move, pull the edge to resize.",
        shapes: { rects: 13, lines: 0, groups: 5 },
    },
];

const noop = () => undefined;

/** The clickable tiles in the order they are on the page. */
function tileButtons(): HTMLElement[] {
    return screen.getAllByRole("button");
}

/** The html of each tile, read from the children of the grid. */
function tileHtml(current?: Kind): string[] {
    const { container } = render(<ViewTypeTileGrid current={current} onSelect={noop} />);
    const grid = container.firstElementChild;
    const html = Array.from(grid?.children ?? []).map((tile) => tile.outerHTML);
    cleanup();
    return html;
}

afterEach(cleanup);

describe("ViewTypeTileGrid view types", () => {
    it("shows one tile per view type in the fixed order", () => {
        render(<ViewTypeTileGrid onSelect={noop} />);

        expect(tileButtons().map((tile) => tile.textContent)).toEqual(
            TILES.map((tile) => `${tr(tile.title)}${tr(tile.description)}`),
        );
    });

    it.each(TILES)("shows the translated title and description of $kind", ({ kind, title, description }) => {
        render(<ViewTypeTileGrid onSelect={noop} />);
        const tile = tileButtons()[TILES.findIndex((entry) => entry.kind === kind)];

        expect(within(tile).getByText(tr(title))).toBeTruthy();
        expect(within(tile).getByText(tr(description))).toBeTruthy();
    });

    it.each(TILES)("shows the picture of $kind in its tile", ({ kind, shapes }) => {
        render(<ViewTypeTileGrid onSelect={noop} />);
        const tile = tileButtons()[TILES.findIndex((entry) => entry.kind === kind)];
        const pictures = tile.querySelectorAll("svg");

        expect(pictures.length).toBe(1);
        expect({
            rects: pictures[0].querySelectorAll("rect").length,
            lines: pictures[0].querySelectorAll("line").length,
            groups: pictures[0].querySelectorAll("g").length,
        }).toEqual(shapes);
    });

    it.each(TILES)("reports $kind when its tile is clicked", ({ kind }) => {
        const onSelect = vi.fn();
        render(<ViewTypeTileGrid onSelect={onSelect} />);

        fireEvent.click(tileButtons()[TILES.findIndex((entry) => entry.kind === kind)]);

        expect(onSelect.mock.calls).toEqual([[kind]]);
    });

    it.each(TILES)("marks only the tile of $kind when $kind is the current view type", ({ kind }) => {
        const plain = tileHtml();
        const marked = tileHtml(kind);

        expect(plain.length).toBe(TILES.length);
        expect(marked.length).toBe(TILES.length);
        const changed = TILES.filter((_tile, index) => plain[index] !== marked[index]).map((tile) => tile.kind);
        expect(changed).toEqual([kind]);
    });

    it("marks no tile when no view type is chosen yet", () => {
        // The frame is the tile element without its content. Without a current type all frames are equal.
        const framesOf = (current?: Kind): string[] => {
            const { container } = render(<ViewTypeTileGrid current={current} onSelect={noop} />);
            const frames = Array.from(container.firstElementChild?.children ?? []).map((tile) => {
                const frame = tile.cloneNode(false);
                return frame instanceof Element ? frame.outerHTML : "";
            });
            cleanup();
            return frames;
        };

        const plain = framesOf();
        expect(plain.length).toBe(TILES.length);
        expect(new Set(plain).size).toBe(1);
        // The check above can see a mark. With a current type one frame differs.
        expect(new Set(framesOf("kanban")).size).toBe(2);
    });
});

describe("ViewTypeChooser view types", () => {
    it("shows the same tiles in the modal with the translated modal label", () => {
        render(<ViewTypeChooser open={true} onClose={noop} onSelect={noop} />);

        const dialog = screen.getByRole("dialog");
        expect(dialog.getAttribute("aria-label")).toBe(tr("Choose a view type"));
        expect(within(dialog).getAllByRole("button").map((tile) => tile.textContent)).toEqual(
            TILES.map((tile) => `${tr(tile.title)}${tr(tile.description)}`),
        );
    });

    it("shows no tiles while the modal is closed", () => {
        render(<ViewTypeChooser open={false} onClose={noop} onSelect={noop} />);

        expect(screen.queryAllByRole("button")).toEqual([]);
    });

    it.each(TILES)("reports $kind and then closes when its tile is clicked", ({ kind }) => {
        const calls: string[] = [];
        render(
            <ViewTypeChooser
                open={true}
                onClose={() => calls.push("close")}
                onSelect={(picked) => calls.push(`select ${picked}`)}
            />,
        );

        fireEvent.click(tileButtons()[TILES.findIndex((entry) => entry.kind === kind)]);

        expect(calls).toEqual([`select ${kind}`, "close"]);
    });

    it.each(TILES)("marks only the tile of $kind in the modal when $kind is the current view type", ({ kind }) => {
        const htmlOf = (current?: Kind): string[] => {
            render(<ViewTypeChooser open={true} current={current} onClose={noop} onSelect={noop} />);
            // The tile is the button itself (a native button since herp-ui, handover 10.10).
            const html = tileButtons().map((tile) => tile.outerHTML);
            cleanup();
            return html;
        };
        const plain = htmlOf();
        const marked = htmlOf(kind);

        const changed = TILES.filter((_tile, index) => plain[index] !== marked[index]).map((tile) => tile.kind);
        expect(changed).toEqual([kind]);
    });
});
