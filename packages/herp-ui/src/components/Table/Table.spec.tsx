// @vitest-environment jsdom
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Checkbox } from "../Checkbox/Checkbox";
import { Table, TableBody, TableCell, TableHead, TableRow, TableSortLabel } from "./Table";
import { TablePagination } from "./TablePagination";

/**
 * @file Specs of the herp-ui Table, TablePagination and Checkbox contracts: head cells are `th`
 * with `scope="col"` and announce their sort, body cells are `td`; a selected row is
 * `aria-selected`; the pagination shows the range, blocks the buttons at the ends and asks for the
 * next page; the Checkbox reports ticks, shows the mixed state and keeps a click from the row.
 * Rendered with react-dom into jsdom (no Testing Library).
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    React.act(() => root.unmount());
    container.remove();
});

async function render(element: React.ReactElement): Promise<void> {
    await React.act(async () => {
        root.render(element);
    });
}

async function click(element: Element | null | undefined): Promise<void> {
    await React.act(async () => {
        (element as HTMLElement | null | undefined)?.click();
    });
}

describe("Table", () => {
    it("renders head cells as sortable column headers and body cells as data cells", async () => {
        await render(
            <Table>
                <TableHead>
                    <TableRow>
                        <TableCell sortDirection="desc"><TableSortLabel active direction="desc">Order</TableSortLabel></TableCell>
                        <TableCell>Customer</TableCell>
                    </TableRow>
                </TableHead>
                <TableBody>
                    <TableRow selected><TableCell>2026-0142</TableCell><TableCell align="right">1</TableCell></TableRow>
                </TableBody>
            </Table>,
        );
        const headers = container.querySelectorAll("thead th");
        expect(headers.length).toBe(2);
        expect(headers[0]?.getAttribute("scope")).toBe("col");
        expect(headers[0]?.getAttribute("aria-sort")).toBe("descending");
        expect(headers[1]?.hasAttribute("aria-sort")).toBe(false);
        expect(container.querySelectorAll("tbody td").length).toBe(2);
        expect(container.querySelector("tbody tr")?.getAttribute("aria-selected")).toBe("true");
        expect(container.querySelector("thead button")?.getAttribute("type")).toBe("button");
    });
});

describe("TablePagination", () => {
    it("shows the range, blocks previous on the first page and asks for the next", async () => {
        const onPageChange = vi.fn();
        await render(<TablePagination count={128} page={0} rowsPerPage={25} rowsPerPageOptions={[25]} onPageChange={onPageChange} />);
        expect(container.textContent).toContain("1–25 of 128");
        const previous = container.querySelector<HTMLButtonElement>("[aria-label='Go to previous page']");
        const next = container.querySelector<HTMLButtonElement>("[aria-label='Go to next page']");
        expect(previous?.disabled).toBe(true);
        await click(next);
        expect(onPageChange.mock.calls[0]?.[1]).toBe(1);
    });

    it("blocks next on the last page", async () => {
        await render(<TablePagination count={128} page={5} rowsPerPage={25} rowsPerPageOptions={[25]} onPageChange={vi.fn()} />);
        expect(container.textContent).toContain("126–128 of 128");
        expect(container.querySelector<HTMLButtonElement>("[aria-label='Go to next page']")?.disabled).toBe(true);
    });
});

describe("Checkbox", () => {
    it("reports a tick and keeps the click from the row", async () => {
        const onCheckedChange = vi.fn();
        const onRowClick = vi.fn();
        await render(
            <div onClick={onRowClick}>
                <Checkbox aria-label="Select" checked={false} onCheckedChange={onCheckedChange} onClick={(event) => event.stopPropagation()} />
            </div>,
        );
        await click(container.querySelector("[role=checkbox]"));
        expect(onCheckedChange).toHaveBeenCalledWith(true);
        expect(onRowClick).not.toHaveBeenCalled();
    });

    it("shows the mixed state", async () => {
        await render(<Checkbox aria-label="Some" indeterminate />);
        expect(container.querySelector("[role=checkbox]")?.getAttribute("aria-checked")).toBe("mixed");
    });
});
