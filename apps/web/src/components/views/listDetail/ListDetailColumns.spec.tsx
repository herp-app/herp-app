import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Provider, createStore } from "jotai";
import ListDetailColumns, { DEFAULT_LIST_SHARE, clampListShare } from "./ListDetailColumns";

/**
 * @file Unit tests of the list + detail columns: both columns render, the divider starts at the
 * narrow default, moves with the arrow keys within its bounds, and the list's share is remembered
 * per view in localStorage (and read back for the next mount of that view).
 */

vi.mock("../../translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));

function renderColumns(storageKey: string) {
    return render(<Provider store={createStore()}>
        <ListDetailColumns storageKey={storageKey} list={<div>the list</div>} detail={<div>the record</div>} />
    </Provider>);
}

describe("ListDetailColumns", () => {
    it("shows the list on the left and the record on the right, the list narrow by default", () => {
        renderColumns("View.spec1");

        expect(screen.getByText("the list")).toBeTruthy();
        expect(screen.getByText("the record")).toBeTruthy();
        expect(screen.getByRole("separator").getAttribute("aria-valuenow")).toBe(String(Math.round(DEFAULT_LIST_SHARE * 100)));
    });

    it("moves the divider with the arrow keys and remembers the share per view", () => {
        const { unmount } = renderColumns("View.spec2");
        const divider = screen.getByRole("separator");

        fireEvent.keyDown(divider, { key: "ArrowRight" });
        fireEvent.keyDown(divider, { key: "ArrowRight" });
        expect(divider.getAttribute("aria-valuenow")).toBe("34");
        expect(window.localStorage.getItem("herp.listDetail.listShare.View.spec2")).toBe("0.340");
        unmount();

        renderColumns("View.spec2");
        expect(screen.getByRole("separator").getAttribute("aria-valuenow")).toBe("34");
        expect(window.localStorage.getItem("herp.listDetail.listShare.View.spec1")).toBeNull();
    });

    it("keeps the share within its bounds and the columns' minimum widths", () => {
        expect(clampListShare(0.01)).toBe(0.15);
        expect(clampListShare(0.99)).toBe(0.75);
        // 1000 px: the record keeps at least 320 px, the list at least 220 px.
        expect(clampListShare(0.9, 1000)).toBeCloseTo(0.68);
        expect(clampListShare(0.1, 1000)).toBeCloseTo(0.22);
    });
});
