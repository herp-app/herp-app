import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { Provider, createStore } from "jotai";

/**
 * @file Spec of the version list: the time of a version shows in the display zone, never in the
 * zone of the process. So run it also under TZ=Europe/Berlin or TZ=Pacific/Auckland. The moment
 * 2026-03-28T23:30Z is the evening of the 28th in New York and already the 29th in Berlin.
 */

vi.mock("../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));
const RECORD_HID = "Content__shop__orders.65f000000000000000000031";
const VERSIONS = vi.hoisted(() => ({
    data: [{
        _hid: "Version.65f000000000000000000041",
        parent: "Content__shop__orders.65f000000000000000000031",
        action: "update",
        createdAt: "2026-03-28T23:30:00.000Z",
        createdBy: { realName: "Ada" },
    }],
    length: 1,
}));
vi.mock("../../utils/useConfiguration", () => ({ default: () => ({ data: VERSIONS }) }));

const { default: LayoutVersions } = await import("./LayoutVersions");
const { displayStateAtom } = await import("../displays/DisplayContext");
const { displayTimeZoneAtom } = await import("../../utils/displayTimeZone");

afterEach(() => cleanup());

describe("<LayoutVersions> time of a version", () => {
    it("shows the time in the display zone", () => {
        const store = createStore();
        store.set(displayTimeZoneAtom, "America/New_York");
        store.set(displayStateAtom, { ...store.get(displayStateAtom), values: { _hid: RECORD_HID } });
        const { getByText } = render(<Provider store={store}><LayoutVersions /></Provider>);

        const line = () => getByText(/ · Ada$/).textContent;
        expect(line()).toMatch(/\b28\b/);
        expect(line()).toMatch(/\b(7|19):30:00\b/);

        // The zone comes from the atom. In Berlin it is already the 29th.
        act(() => { store.set(displayTimeZoneAtom, "Europe/Berlin"); });
        expect(line()).toMatch(/\b29\b/);
        expect(line()).toMatch(/\b(12|00?):30:00\b/);
    });
});
